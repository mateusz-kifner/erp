// Step 6.4 stage S11 (plan §5.1 gate 3, §7 row S11 "flag-gated
// procedures"): the `email.google.status` procedure — the flag-gated
// OAuth status surface the settings UI (S15) reads.
//
// OFFLINE (no database): the flag gate runs INSIDE the handler BEFORE
// any DB work, so the flag-off denial and the role-gate denial are
// provable without DATABASE_URL (the root battery covers them).
//
// GATED (plan §7 DB-skip convention): with the wiring on — the credential
// scoping (the S2 existence-hiding rule), the §3.4-derived connection
// state, and the STRUCTURAL NON-LEAK (§3.5 precedent applied to tokens):
// the response carries only {credentialId, connected, tokenExpiresAt} —
// the token table's columns are unreachable by every router query, and
// this procedure selects `expiresAt` alone (./store.ts
// getGoogleCredentialStatus). Fixtures are RUN-namespaced; afterAll
// removes every row the file created.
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
import { inArray } from "drizzle-orm";
import {
  email_credentials,
  email_credentials_to_users,
  getDb,
  users,
} from "@bluevoid/db";
import { TRPCError } from "@trpc/server";

import { emailRouter } from "../router";
import { storeOauthTokens } from "./store";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s11-proc-alice-${RUN}`; // employee, assigned credentials
const bob = `s11-proc-bob-${RUN}`; // employee, the FOREIGN credential's owner

const CLIENT_ID = "s11-mock-client-id.apps.googleusercontent.com";
const CLIENT_SECRET = "s11-mock-client-secret";

type Caller = ReturnType<typeof emailRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailRouter.createCaller({ session: { user: { id: userId, role } } });

// ---------------------------------------------------------------------------
// Offline: the gate denials (no database needed)
// ---------------------------------------------------------------------------

describe("email.google.status — gate denials (offline)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("refuses FORBIDDEN when the wiring is off — before any DB work", async () => {
    // Default-off posture: no EMAIL_GOOGLE_OAUTH in the environment.
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", undefined);
    vi.stubEnv("GOOGLE_CLIENT_ID", undefined);
    vi.stubEnv("GOOGLE_CLIENT_SECRET", undefined);

    const error = await caller("s11-proc-nobody")
      .google.status({ credentialId: 1 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("FORBIDDEN");
    expect((error as TRPCError).message).toBe(
      "Google OAuth is not enabled on this server",
    );
  });

  it("refuses FORBIDDEN for a non-employee role (the role middleware, first in the chain)", async () => {
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", undefined);
    vi.stubEnv("GOOGLE_CLIENT_ID", undefined);
    vi.stubEnv("GOOGLE_CLIENT_SECRET", undefined);

    const error = await caller("s11-proc-nobody", "normal")
      .google.status({ credentialId: 1 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("FORBIDDEN");
    expect((error as TRPCError).message).toContain(
      "User doesn't have permissions to access resource of Employee role",
    );
  });
});

// ---------------------------------------------------------------------------
// Gated: scoping + connection state + the structural non-leak
// ---------------------------------------------------------------------------

let aliceCredentialId = 0; // assigned password credential, NO token row
let aliceOauthCredentialId = 0; // assigned oauth2 credential + token row
let bobCredentialId = 0; // FOREIGN (assigned to bob, not alice)
const createdCredentialIds: number[] = [];

const TOKEN_EXPIRES_AT = new Date("2027-01-15T10:00:00.000Z");

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  await db
    .insert(users)
    .values([
      { id: alice, name: "S11 Proc Alice", email: `${alice}@example.com`, role: "employee" },
      { id: bob, name: "S11 Proc Bob", email: `${bob}@example.com`, role: "employee" },
    ]);

  const [aCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: `s11-proc-alice-${RUN}@example.invalid`,
      protocol: "imap",
      password: "s11-proc-secret",
      authType: "password",
    })
    .returning({ id: email_credentials.id });
  const [oCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.gmail.com",
      port: 993,
      user: `s11-proc-alice-oauth-${RUN}@example.invalid`,
      protocol: "imap",
      password: "",
      authType: "oauth2",
      smtpHost: "smtp.gmail.com",
      smtpPort: 465,
      smtpSecure: true,
    })
    .returning({ id: email_credentials.id });
  const [bCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: `s11-proc-bob-${RUN}@example.invalid`,
      protocol: "imap",
      password: "s11-proc-bob-secret",
      authType: "password",
    })
    .returning({ id: email_credentials.id });
  if (!aCred || !oCred || !bCred) throw new Error("[s11] procedure seed failed");
  aliceCredentialId = aCred.id;
  aliceOauthCredentialId = oCred.id;
  bobCredentialId = bCred.id;
  createdCredentialIds.push(aCred.id, oCred.id, bCred.id);

  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    { emailCredentialsId: aliceOauthCredentialId, userId: alice },
    { emailCredentialsId: bobCredentialId, userId: bob },
  ]);

  // The oauth2 credential's token row — encrypted, with a known expiry.
  vi.stubEnv("BETTER_AUTH_SECRET", `s11-proc-secret-${RUN}`);
  await storeOauthTokens(aliceOauthCredentialId, {
    accessToken: "s11-proc-at-plaintext-DO-NOT-LEAK",
    refreshToken: "s11-proc-rt-plaintext-DO-NOT-LEAK",
    expiresAt: TOKEN_EXPIRES_AT,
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
  await db.delete(users).where(inArray(users.id, [alice, bob]));
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.skipIf(!hasDatabase)("email.google.status — scoped status + non-leak (§5.1 gate 3)", () => {
  beforeEach(() => {
    // The §5.1 full wiring (the handler's flag gate must pass to reach
    // the DB — the offline describe above covers the off posture).
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", "true");
    vi.stubEnv("GOOGLE_CLIENT_ID", CLIENT_ID);
    vi.stubEnv("GOOGLE_CLIENT_SECRET", CLIENT_SECRET);
    vi.stubEnv("BETTER_AUTH_SECRET", `s11-proc-secret-${RUN}`);
  });

  it("an assigned password credential (no token row) => connected:false, null expiry", async () => {
    const status = await caller(alice).google.status({
      credentialId: aliceCredentialId,
    });
    expect(status).toEqual({
      credentialId: aliceCredentialId,
      connected: false,
      tokenExpiresAt: null,
    });
  });

  it("an assigned oauth2 credential WITH a token row => connected:true + the expiry", async () => {
    const status = await caller(alice).google.status({
      credentialId: aliceOauthCredentialId,
    });
    expect(status.credentialId).toBe(aliceOauthCredentialId);
    expect(status.connected).toBe(true);
    expect(status.tokenExpiresAt?.toISOString()).toBe(TOKEN_EXPIRES_AT.toISOString());
  });

  it("a FOREIGN credential (someone else's assignment) => NOT_FOUND, message verbatim", async () => {
    const error = await caller(alice)
      .google.status({ credentialId: bobCredentialId })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("NOT_FOUND");
    // The S2 existence-hiding rule — foreign and unknown indistinguishable.
    expect((error as TRPCError).message).toBe("emailCredentials not found");
  });

  it("an UNKNOWN credential id => the SAME NOT_FOUND (existence hiding)", async () => {
    const error = await caller(alice)
      .google.status({ credentialId: 999_999_999 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect((error as TRPCError).code).toBe("NOT_FOUND");
    expect((error as TRPCError).message).toBe("emailCredentials not found");
  });

  it("the response carries NO token material — structural non-leak (§3.5 precedent)", async () => {
    const status = await caller(alice).google.status({
      credentialId: aliceOauthCredentialId,
    });
    // Exactly the derived state — no token columns exist in the payload.
    expect(Object.keys(status).sort()).toEqual(
      ["connected", "credentialId", "tokenExpiresAt"].sort(),
    );
    const serialized = JSON.stringify(status);
    expect(serialized).not.toContain("s11-proc-at-plaintext-DO-NOT-LEAK");
    expect(serialized).not.toContain("s11-proc-rt-plaintext-DO-NOT-LEAK");
    // Neither the envelope prefix nor the field names of the token table.
    expect(serialized).not.toContain("v1.");
    expect(serialized).not.toContain("accessToken");
    expect(serialized).not.toContain("refreshToken");
  });

  it("rejects a non-positive credentialId at the boundary (the zod input)", async () => {
    const error = await caller(alice)
      .google.status({ credentialId: 0 })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    // tRPC maps a zod parse failure to BAD_REQUEST.
    expect((error as TRPCError).code).toBe("BAD_REQUEST");
  });
});