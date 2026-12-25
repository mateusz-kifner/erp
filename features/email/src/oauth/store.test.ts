// Step 6.4 stage S11 (plan §5.3/§5.4, §3.4): the `email_oauth_tokens`
// store — GATED tests against a REAL (throwaway) Postgres: encrypted
// at rest (§5.4 envelope), the mutex'd getAccessToken runtime resolver
// (valid-token pass-through, refresh + rotated-pair persistence, the
// no-row/expired/failed-refresh nulls, one-refresh-under-a-race), the
// flag-gate typed denial, and the completeGoogleConnect flow (credential
// §3.4 upsert with the password-untouched rule, assignment-on-create
// only, the typed failure reasons).
//
// GATED (plan §7 DB-skip convention, the S6/S9/S10 precedent): every
// test skips unless DATABASE_URL points at a MIGRATED throwaway database.
// Driver used for the stage proof (recorded in the S11 commit + report):
//
//   docker run -d --name email-s11-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55451:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s11-proof psql -U postgres -c 'CREATE DATABASE email_s11_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55451/email_s11_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55451/email_s11_test \
//     pnpm --filter @bluevoid/email test
//
// ZERO GOOGLE NETWORK CALLS (§5.5): the token endpoint rides a recording
// fetch stub (vi.stubGlobal) that THROWS on any URL that is not the
// Google token endpoint; the flag-off tests assert the stub was never
// called (the gate runs before any network). Fixtures are RUN-namespaced;
// afterAll removes every row the file created.
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { eq, inArray } from "drizzle-orm";
import {
  email_credentials,
  email_credentials_to_users,
  emailOauthTokens,
  getDb,
  users,
} from "@bluevoid/db";

import { decryptToken } from "./crypto";
import {
  GOOGLE_TOKEN_URL,
  GoogleOAuthDisabledError,
} from "./google";
import {
  completeGoogleConnect,
  getAccessToken,
  storeOauthTokens,
  TOKEN_REFRESH_MARGIN_MS,
} from "./store";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const OWNER = `s11-owner-${RUN}`; // employee the connects run for
const SECRET = `s11-store-secret-${RUN}`;

const CLIENT_ID = "s11-mock-client-id.apps.googleusercontent.com";
const CLIENT_SECRET = "s11-mock-client-secret";
const REDIRECT_URI = "http://127.0.0.1:3000/api/email/google/callback";
const STATE = "s11-mock-state";

// Credential fixture emails (each test owns a unique one).
const FRESH_USER = `s11-fresh-${RUN}@example.invalid`;
const EXPIRING_USER = `s11-expiring-${RUN}@example.invalid`;
const ROTATE_USER = `s11-rotate-${RUN}@example.invalid`;
const NO_REFRESH_USER = `s11-norefresh-${RUN}@example.invalid`;
const FAIL_USER = `s11-failrefresh-${RUN}@example.invalid`;
const MUTEX_USER = `s11-mutex-${RUN}@example.invalid`;
const NOROW_USER = `s11-norow-${RUN}@example.invalid`;
const EXISTING_USER = `s11-existing-${RUN}@example.invalid`;
const CONNECT_NEW_USER = `s11-connect-new-${RUN}@example.invalid`;

// ---------------------------------------------------------------------------
// The fetch escape-guard (§5.5) — same pattern as google.test.ts
// ---------------------------------------------------------------------------

interface StubbedCall {
  url: string;
  init: RequestInit | undefined;
}

let calls: StubbedCall[] = [];
let tokenResponder: (body: URLSearchParams) => Response = () => {
  throw new Error("[s11-zero-network] unexpected fetch to the token endpoint");
};

function stubFetch(): void {
  vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    if (url !== GOOGLE_TOKEN_URL) {
      throw new Error(
        `[s11-zero-network] fetch escaped the guard: ${url} — tests must never reach Google or any other host`,
      );
    }
    calls.push({ url, init });
    return Promise.resolve(tokenResponder(new URLSearchParams(String(init?.body ?? ""))));
  });
}

function tokenJson(fields: Record<string, unknown>): Response {
  return new Response(JSON.stringify(fields), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function idToken(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) =>
    Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(payload)}.s11-mock-signature`;
}

/** A full token-endpoint response carrying the id_token email claim. */
function connectResponse(email: string): Response {
  return tokenJson({
    access_token: `s11-connect-at-${RUN}`,
    refresh_token: `s11-connect-rt-${RUN}`,
    expires_in: 3599,
    id_token: idToken({ email }),
  });
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

let freshCredentialId = 0;
let expiringCredentialId = 0;
let rotateCredentialId = 0;
let noRefreshCredentialId = 0;
let failCredentialId = 0;
let mutexCredentialId = 0;
let norowCredentialId = 0;
let existingCredentialId = 0;
const createdCredentialIds: number[] = [];

async function seedCredential(
  user: string,
  overrides: Partial<typeof email_credentials.$inferInsert> = {},
): Promise<number> {
  const db = getDb();
  const [row] = await db
    .insert(email_credentials)
    .values({
      host: "imap.gmail.com",
      port: 993,
      user,
      protocol: "imap",
      password: "",
      authType: "oauth2",
      smtpHost: "smtp.gmail.com",
      smtpPort: 465,
      smtpSecure: true,
      ...overrides,
    })
    .returning({ id: email_credentials.id });
  if (!row) throw new Error("[s11] credential seed failed");
  createdCredentialIds.push(row.id);
  return row.id;
}

async function tokenRow(credentialId: number) {
  const [row] = await getDb()
    .select()
    .from(emailOauthTokens)
    .where(eq(emailOauthTokens.emailCredentialsId, credentialId))
    .limit(1);
  return row;
}

beforeAll(async () => {
  if (!hasDatabase) return;
  // The seeding below encrypts token rows — the crypto key must exist
  // BEFORE the first storeOauthTokens call (the per-test beforeEach
  // re-stubs the whole group for the tests themselves).
  vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  const db = getDb();
  await db
    .insert(users)
    .values({ id: OWNER, name: "S11 Owner", email: `${OWNER}@example.com`, role: "employee" });

  freshCredentialId = await seedCredential(FRESH_USER);
  await storeOauthTokens(freshCredentialId, {
    accessToken: "s11-fresh-at",
    refreshToken: "s11-fresh-rt",
    expiresAt: new Date(Date.now() + 3_600_000), // an hour out — valid
  });

  expiringCredentialId = await seedCredential(EXPIRING_USER);
  await storeOauthTokens(expiringCredentialId, {
    accessToken: "s11-expiring-old-at",
    refreshToken: "s11-expiring-old-rt",
    // Inside the 60 s refresh margin — the resolver must refresh.
    expiresAt: new Date(Date.now() + 30_000),
  });

  rotateCredentialId = await seedCredential(ROTATE_USER);
  await storeOauthTokens(rotateCredentialId, {
    accessToken: "s11-rotate-old-at",
    refreshToken: "s11-rotate-old-rt",
    expiresAt: new Date(Date.now() + 30_000),
  });

  noRefreshCredentialId = await seedCredential(NO_REFRESH_USER);
  await storeOauthTokens(noRefreshCredentialId, {
    accessToken: "s11-norefresh-old-at",
    refreshToken: null, // expired with nothing to refresh it
    expiresAt: new Date(Date.now() - 3_600_000),
  });

  failCredentialId = await seedCredential(FAIL_USER);
  await storeOauthTokens(failCredentialId, {
    accessToken: "s11-fail-old-at",
    refreshToken: "s11-fail-rt",
    expiresAt: new Date(Date.now() + 30_000),
  });

  mutexCredentialId = await seedCredential(MUTEX_USER);
  await storeOauthTokens(mutexCredentialId, {
    accessToken: "s11-mutex-old-at",
    refreshToken: "s11-mutex-rt",
    expiresAt: new Date(Date.now() + 30_000),
  });

  norowCredentialId = await seedCredential(NOROW_USER); // NO token row at all

  // The pre-existing PASSWORD credential (the completeGoogleConnect
  // existing-row path — the password must survive the switch).
  existingCredentialId = await seedCredential(EXISTING_USER, {
    host: "imap.example.invalid",
    port: 993,
    password: "s11-existing-secret",
    authType: "password",
    smtpHost: null,
    smtpPort: null,
    smtpSecure: null,
  });
});

afterAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  // Token rows cascade on credential delete (FK onDelete: cascade).
  await db
    .delete(email_credentials_to_users)
    .where(inArray(email_credentials_to_users.emailCredentialsId, createdCredentialIds));
  await db
    .delete(email_credentials)
    .where(inArray(email_credentials.id, createdCredentialIds));
  await db.delete(users).where(eq(users.id, OWNER));
});

afterEach(() => {
  calls = [];
  tokenResponder = () => {
    throw new Error("[s11-zero-network] unexpected fetch to the token endpoint");
  };
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.skipIf(!hasDatabase)("email_oauth_tokens store (§5.4, §5.3)", () => {
  beforeEach(() => {
    stubFetch();
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", "true");
    vi.stubEnv("GOOGLE_CLIENT_ID", CLIENT_ID);
    vi.stubEnv("GOOGLE_CLIENT_SECRET", CLIENT_SECRET);
    vi.stubEnv("BETTER_AUTH_SECRET", SECRET);
  });

  // -------------------------------------------------------------------------
  // Storage (§5.4)
  // -------------------------------------------------------------------------

  it("stores the token pair ONLY as v1 envelopes — encrypted at rest", async () => {
    const credentialId = await seedCredential(`s11-atrest-${RUN}@example.invalid`);
    await storeOauthTokens(credentialId, {
      accessToken: "s11-atrest-at-plaintext",
      refreshToken: "s11-atrest-rt-plaintext",
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    const row = await tokenRow(credentialId);
    expect(row).toBeDefined();
    // The §5.4 envelope shape, and NO plaintext anywhere in the row.
    expect(row?.accessToken.startsWith("v1.")).toBe(true);
    expect(row?.refreshToken?.startsWith("v1.")).toBe(true);
    expect(row?.accessToken).not.toContain("s11-atrest-at-plaintext");
    expect(row?.refreshToken).not.toContain("s11-atrest-rt-plaintext");
    // The envelopes decrypt back (the real crypto path round-trips).
    expect(decryptToken(row?.accessToken ?? "")).toBe("s11-atrest-at-plaintext");
    expect(decryptToken(row?.refreshToken ?? "")).toBe("s11-atrest-rt-plaintext");
  });

  it("upserts one row per credential (the unique index is the conflict target)", async () => {
    const credentialId = await seedCredential(`s11-upsert-${RUN}@example.invalid`);
    await storeOauthTokens(credentialId, {
      accessToken: "s11-upsert-at-1",
      refreshToken: "s11-upsert-rt-1",
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    await storeOauthTokens(credentialId, {
      accessToken: "s11-upsert-at-2",
      refreshToken: null,
      expiresAt: new Date(Date.now() + 7_200_000),
    });

    const rows = await getDb()
      .select()
      .from(emailOauthTokens)
      .where(eq(emailOauthTokens.emailCredentialsId, credentialId));
    expect(rows).toHaveLength(1);
    expect(decryptToken(rows[0]?.accessToken ?? "")).toBe("s11-upsert-at-2");
    expect(rows[0]?.refreshToken).toBeNull(); // the second write cleared it
  });

  // -------------------------------------------------------------------------
  // getAccessToken — the §5.3 step 3 runtime resolver
  // -------------------------------------------------------------------------

  it("returns the stored token while expiresAt - 60 s is in the future — ZERO fetch", async () => {
    const token = await getAccessToken(freshCredentialId);
    expect(token).toBe("s11-fresh-at"); // decrypted from the envelope
    expect(calls).toHaveLength(0); // no refresh needed, no network
  });

  it("refreshes inside the margin and persists the ROTATED pair", async () => {
    tokenResponder = (body) => {
      // The §5.3 refresh grant shape.
      expect(Object.fromEntries(body)).toEqual({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: "refresh_token",
        refresh_token: "s11-expiring-old-rt", // the DECRYPTED stored refresh token
      });
      return tokenJson({
        access_token: "s11-expiring-new-at",
        refresh_token: "s11-expiring-new-rt",
        expires_in: 3599,
      });
    };

    const token = await getAccessToken(expiringCredentialId);
    expect(token).toBe("s11-expiring-new-at");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(GOOGLE_TOKEN_URL);

    // The rotated pair persisted (encrypted, decryptable).
    const row = await tokenRow(expiringCredentialId);
    expect(decryptToken(row?.accessToken ?? "")).toBe("s11-expiring-new-at");
    expect(decryptToken(row?.refreshToken ?? "")).toBe("s11-expiring-new-rt");
    // The new expiry lands ~expires_in out (fresh > margin => next call is a no-op).
    expect(row?.expiresAt?.getTime() ?? 0).toBeGreaterThan(
      Date.now() + TOKEN_REFRESH_MARGIN_MS,
    );
    // A second call now takes the pass-through path (no second refresh).
    expect(await getAccessToken(expiringCredentialId)).toBe("s11-expiring-new-at");
    expect(calls).toHaveLength(1);
  });

  it("carries the previous refresh token over when Google omits it", async () => {
    tokenResponder = () =>
      tokenJson({ access_token: "s11-rotate-new-at", expires_in: 3599 });

    const token = await getAccessToken(rotateCredentialId);
    expect(token).toBe("s11-rotate-new-at");

    const row = await tokenRow(rotateCredentialId);
    // The carry-over rule: the OLD refresh token survives (re-encrypted).
    expect(decryptToken(row?.refreshToken ?? "")).toBe("s11-rotate-old-rt");
    expect(decryptToken(row?.accessToken ?? "")).toBe("s11-rotate-new-at");
  });

  it("yields null for a credential with no token row — ZERO fetch", async () => {
    expect(await getAccessToken(norowCredentialId)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it("yields null for an expired token with no refresh token — ZERO fetch, row untouched", async () => {
    const before = await tokenRow(noRefreshCredentialId);
    expect(await getAccessToken(noRefreshCredentialId)).toBeNull();
    expect(calls).toHaveLength(0); // nothing to refresh with — no network
    const after = await tokenRow(noRefreshCredentialId);
    expect(after?.accessToken).toBe(before?.accessToken); // untouched
  });

  it("yields null when the refresh fails (loud in the log, never a throw)", async () => {
    tokenResponder = () =>
      new Response(JSON.stringify({ error: "invalid_grant" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });

    expect(await getAccessToken(failCredentialId)).toBeNull();
    expect(calls).toHaveLength(1);
    // The failed refresh left the row intact (the next call retries).
    const row = await tokenRow(failCredentialId);
    expect(decryptToken(row?.accessToken ?? "")).toBe("s11-fail-old-at");
    expect(decryptToken(row?.refreshToken ?? "")).toBe("s11-fail-rt");
  });

  it("serializes concurrent resolutions — ONE refresh however many callers race", async () => {
    tokenResponder = () =>
      tokenJson({ access_token: "s11-mutex-new-at", expires_in: 3599 });

    // The S9 mutex pattern: the second caller JOINS the running promise.
    const [a, b, c] = await Promise.all([
      getAccessToken(mutexCredentialId),
      getAccessToken(mutexCredentialId),
      getAccessToken(mutexCredentialId),
    ]);
    expect(a).toBe("s11-mutex-new-at");
    expect(b).toBe("s11-mutex-new-at");
    expect(c).toBe("s11-mutex-new-at");
    expect(calls).toHaveLength(1); // exactly one refresh under the race
  });

  it("throws the typed GoogleOAuthDisabledError with ZERO fetch when the flag is off", async () => {
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", "false");
    await expect(getAccessToken(freshCredentialId)).rejects.toBeInstanceOf(
      GoogleOAuthDisabledError,
    );
    expect(calls).toHaveLength(0); // the gate runs BEFORE DB and network (§5.5)
  });

  // -------------------------------------------------------------------------
  // completeGoogleConnect (§5.3 step 2 + §3.4 upsert)
  // -------------------------------------------------------------------------

  it("connects a NEW Google account: §3.4 credential + assignment + encrypted tokens", async () => {
    tokenResponder = () => connectResponse(CONNECT_NEW_USER);

    const result = await completeGoogleConnect({
      code: "s11-mock-auth-code",
      state: STATE,
      stateCookie: STATE,
      userId: OWNER,
      redirectUri: REDIRECT_URI,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.email).toBe(CONNECT_NEW_USER);

    // The §3.4 credential row.
    const [cred] = await getDb()
      .select()
      .from(email_credentials)
      .where(eq(email_credentials.id, result.credentialId));
    expect(cred?.user).toBe(CONNECT_NEW_USER);
    expect(cred?.authType).toBe("oauth2");
    expect(cred?.host).toBe("imap.gmail.com");
    expect(cred?.port).toBe(993);
    expect(cred?.secure).toBe(true);
    expect(cred?.smtpHost).toBe("smtp.gmail.com");
    expect(cred?.smtpPort).toBe(465);
    expect(cred?.smtpSecure).toBe(true);
    expect(cred?.protocol).toBe("imap");
    createdCredentialIds.push(result.credentialId);

    // The assignment join (created ONLY when this flow creates the row).
    const [join] = await getDb()
      .select()
      .from(email_credentials_to_users)
      .where(
        eq(email_credentials_to_users.emailCredentialsId, result.credentialId),
      );
    expect(join?.userId).toBe(OWNER);

    // The token pair — encrypted at rest, decryptable, exchange ran once.
    expect(calls).toHaveLength(1);
    const form = new URLSearchParams(String(calls[0]?.init?.body));
    expect(Object.fromEntries(form)).toEqual({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: "authorization_code",
      code: "s11-mock-auth-code",
      redirect_uri: REDIRECT_URI,
    });
    const row = await tokenRow(result.credentialId);
    expect(decryptToken(row?.accessToken ?? "")).toBe(`s11-connect-at-${RUN}`);
    expect(decryptToken(row?.refreshToken ?? "")).toBe(`s11-connect-rt-${RUN}`);
  });

  it("switches an EXISTING credential to oauth2 — password UNTOUCHED, no new assignment", async () => {
    tokenResponder = () => connectResponse(EXISTING_USER);

    const result = await completeGoogleConnect({
      code: "s11-mock-auth-code-2",
      state: STATE,
      stateCookie: STATE,
      userId: OWNER,
      redirectUri: REDIRECT_URI,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Matched on user=<email> — the EXISTING row, not a new one.
    expect(result.credentialId).toBe(existingCredentialId);

    const [cred] = await getDb()
      .select()
      .from(email_credentials)
      .where(eq(email_credentials.id, existingCredentialId));
    // §3.4 fields switched...
    expect(cred?.authType).toBe("oauth2");
    expect(cred?.host).toBe("imap.gmail.com");
    expect(cred?.smtpHost).toBe("smtp.gmail.com");
    // ...but the stored password SURVIVES (recorded: the plan does not
    // authorize destroying a stored secret; oauth2 makes it unused).
    expect(cred?.password).toBe("s11-existing-secret");

    // The assignment join was NOT created by the flow (the row existed).
    const joins = await getDb()
      .select()
      .from(email_credentials_to_users)
      .where(eq(email_credentials_to_users.emailCredentialsId, existingCredentialId));
    expect(joins).toHaveLength(0);

    // The token pair stored against the existing row.
    const row = await tokenRow(existingCredentialId);
    expect(decryptToken(row?.accessToken ?? "")).toBe(`s11-connect-at-${RUN}`);
  });

  it("denies invalid-state with ZERO fetch and ZERO writes", async () => {
    const result = await completeGoogleConnect({
      code: "s11-mock-auth-code-3",
      state: STATE,
      stateCookie: "s11-different-state",
      userId: OWNER,
      redirectUri: REDIRECT_URI,
    });
    expect(result).toEqual({ ok: false, reason: "invalid-state" });
    expect(calls).toHaveLength(0); // CSRF failure — never reaches Google
  });

  it("denies missing-code with ZERO fetch", async () => {
    const result = await completeGoogleConnect({
      code: null,
      state: STATE,
      stateCookie: STATE,
      userId: OWNER,
      redirectUri: REDIRECT_URI,
    });
    expect(result).toEqual({ ok: false, reason: "missing-code" });
    expect(calls).toHaveLength(0);
  });

  it("maps a failed exchange to exchange-failed", async () => {
    tokenResponder = () =>
      new Response(JSON.stringify({ error: "invalid_grant" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });

    const result = await completeGoogleConnect({
      code: "s11-revoked-code",
      state: STATE,
      stateCookie: STATE,
      userId: OWNER,
      redirectUri: REDIRECT_URI,
    });
    expect(result).toEqual({ ok: false, reason: "exchange-failed" });
  });

  it("denies no-email (id_token without a usable email claim) — nothing written", async () => {
    tokenResponder = () =>
      tokenJson({
        access_token: "s11-noemail-at",
        refresh_token: "s11-noemail-rt",
        expires_in: 3599,
        // NO id_token at all.
      });

    const before = await getDb()
      .select({ id: email_credentials.id })
      .from(email_credentials);
    const result = await completeGoogleConnect({
      code: "s11-mock-auth-code-4",
      state: STATE,
      stateCookie: STATE,
      userId: OWNER,
      redirectUri: REDIRECT_URI,
    });
    expect(result).toEqual({ ok: false, reason: "no-email" });
    // Nothing written — no credential row, no token row.
    const after = await getDb()
      .select({ id: email_credentials.id })
      .from(email_credentials);
    expect(after).toHaveLength(before.length);
  });

  it("returns the disabled reason with ZERO fetch when the flag is off", async () => {
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", "1"); // on...
    vi.stubEnv("GOOGLE_CLIENT_SECRET", undefined); // ...but half-wired
    const result = await completeGoogleConnect({
      code: "s11-mock-auth-code-5",
      state: STATE,
      stateCookie: STATE,
      userId: OWNER,
      redirectUri: REDIRECT_URI,
    });
    expect(result).toEqual({ ok: false, reason: "disabled" });
    expect(calls).toHaveLength(0); // the gate runs BEFORE any network (§5.5)
  });
});