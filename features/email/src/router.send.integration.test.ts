// Integration tests for the step 6.4 S6 send pipeline against a REAL
// Postgres: `email.send` — SMTP transport selection (per-credential
// smtp_* columns, EMAIL_SERVER_* fallback, XOAUTH2 provider hook),
// thread-header construction per the S5 handoff rule (reply References
// = target chain + target's Message-ID), Sent-folder persistence
// (mailbox='Sent', client_user=<credential user>, no uid, seen=true,
// thread_key recomputed at send), and the authz/validation denials
// (unauthorized senders, foreign reply targets, bad payloads,
// PRECONDITION_FAILED when nothing is configured).
//
// GATED (plan §7 DB-skip convention, features/email imap.test.ts
// precedent): every test skips unless DATABASE_URL points at a
// MIGRATED throwaway database, so the offline battery (`pnpm test`
// from the repo root) never touches a database. Driver used for the
// stage proof (recorded in the S6 commit + stage report):
//
//   docker run -d --name email-s6-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55445:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s6-proof psql -U postgres -c 'CREATE DATABASE email_s6_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55445/email_s6_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55445/email_s6_test \
//     pnpm --filter @bluevoid/email test
//
// NEVER a real mail server: the SMTP side rides the injected fake
// transport factory seam (the plan's S6 proof convention — recording
// fake, zero sockets); the best-effort Sent APPEND then fails against
// the fixture's `.invalid` IMAP host exactly as it does in demo mode
// (DNS dead end, logged, send unaffected — the §3.2 best-effort
// contract proven by every test below).
//
// Fixtures are RUN-namespaced (like the S2–S5 suites) so repeated runs
// never collide; afterAll removes every row the file created.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@bluevoid/db";
import {
  email_credentials,
  email_credentials_to_users,
  email_messages,
  users,
} from "@bluevoid/db";
import { emailMessageService } from "@bluevoid/email-message";
import type { SendMailOptions } from "nodemailer";

import { emailRouter } from "./router";
import {
  registerSmtpAccessTokenProvider,
  registerSmtpTransportFactory,
  type ResolvedSmtpTransportOptions,
} from "./smtp";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s6-alice-${RUN}`; // employee WITH smtp-configured credentials
const bob = `s6-bob-${RUN}`; // employee, a credential WITHOUT smtp columns
const carol = `s6-carol-${RUN}`; // normal role — role-gate denial
const erin = `s6-erin-${RUN}`; // employee WITHOUT any credential
const ALICE_USER = `s6-alice-imap-${RUN}@example.invalid`;
const BOB_USER = `s6-bob-imap-${RUN}@example.invalid`;
const ALICE_OAUTH_USER = `s6-alice-oauth-${RUN}@example.invalid`;

const ROOT_ID = `<s6-thread-root-${RUN}@fake.local>`;
const REPLY_ID = `<s6-thread-reply-${RUN}@fake.local>`;
const THREAD_KEY = ROOT_ID;
const BOB_MSG_ID = `<s6-bob-${RUN}@fake.local>`;

type Caller = ReturnType<typeof emailRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailRouter.createCaller({ session: { user: { id: userId, role } } });

let aliceCredentialId = 0; // smtp_* configured (password auth)
let bobCredentialId = 0; // NO smtp_* columns (env-fallback / precondition cases)
let oauthCredentialId = 0; // auth_type='oauth2' + smtp host (XOAUTH2 hook)
let rootMessageId = 0;
let replyMessageId = 0;
let bobMessageId = 0;
let bobCredentialUserId = "";

/** One recorded send: the resolved transport options + the message data. */
interface RecordedSend {
  options: ResolvedSmtpTransportOptions;
  data: SendMailOptions;
}
let recorded: RecordedSend[] = [];

/** The recording fake transport (the plan's injected fake factory). */
function registerRecordingFactory(): void {
  registerSmtpTransportFactory((options) => ({
    async sendMail(data) {
      recorded.push({ options, data });
      return {
        envelope: { from: String(data.from ?? ""), to: [] },
        messageId: String(data.messageId ?? ""),
        accepted: [],
        rejected: [],
        pending: [],
      };
    },
  }));
}

async function sentRowsFor(clientUser: string) {
  return getDb()
    .select({ id: email_messages.id, subject: email_messages.subject })
    .from(email_messages)
    .where(
      and(
        eq(email_messages.clientUser, clientUser),
        eq(email_messages.mailbox, "Sent"),
      ),
    );
}

/** The single recorded send — throws (test failure) when none was recorded. */
function firstSend(): RecordedSend {
  const send = recorded[0];
  if (!send) throw new Error("expected exactly one recorded send");
  return send;
}

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "S6 Alice", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "S6 Bob", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "S6 Carol", email: `${carol}@example.com`, role: "normal" },
    { id: erin, name: "S6 Erin", email: `${erin}@example.com`, role: "employee" },
  ]);

  const [aCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_USER,
      protocol: "imap",
      password: "s6-secret",
      authType: "password",
      smtpHost: "smtp.example.invalid",
      smtpPort: 465,
      smtpSecure: true,
    })
    .returning();
  const [bCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: BOB_USER,
      protocol: "imap",
      password: "s6-secret-2",
      authType: "password",
      // NO smtp_* columns — the precondition/fallback cases.
    })
    .returning();
  const [oCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_OAUTH_USER,
      protocol: "imap",
      password: "",
      authType: "oauth2",
      smtpHost: "smtp.gmail.example.invalid",
      smtpPort: 465,
      smtpSecure: true,
    })
    .returning();
  if (!aCred || !bCred || !oCred) throw new Error("S6 seed: credentials insert failed");
  aliceCredentialId = aCred.id;
  bobCredentialId = bCred.id;
  oauthCredentialId = oCred.id;
  bobCredentialUserId = bCred.user ?? "";

  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    { emailCredentialsId: oauthCredentialId, userId: alice },
    { emailCredentialsId: bobCredentialId, userId: bob },
  ]);

  // The reply fixture — a 2-message thread mirroring the S5 suite's
  // shape (root + reply carrying the chain), both under alice's account.
  const inserted = await db
    .insert(email_messages)
    .values([
      {
        subject: "S6 kampania — root",
        from: "Jan Kowalski <jan@example.com>",
        to: ALICE_USER,
        date: new Date("2026-12-20T09:00:00.000Z"),
        html: "<p>Root.</p>",
        text: "Root text.",
        messageId: ROOT_ID,
        mailbox: "INBOX",
        clientUser: ALICE_USER,
        threadKey: ROOT_ID,
      },
      {
        subject: "Re: S6 kampania — root",
        from: "Jan Kowalski <jan@example.com>",
        to: ALICE_USER,
        date: new Date("2026-12-21T10:00:00.000Z"),
        html: "<p>Reply.</p>",
        text: "Reply text.",
        messageId: REPLY_ID,
        mailbox: "INBOX",
        clientUser: ALICE_USER,
        inReplyTo: ROOT_ID,
        messageReferences: ROOT_ID,
        threadKey: ROOT_ID,
      },
      {
        // Bob's private message — the reply-target scoping denial.
        subject: "S6 bob private",
        from: "bob@example.com",
        to: BOB_USER,
        date: new Date("2026-12-22T08:00:00.000Z"),
        text: "Bob only.",
        messageId: BOB_MSG_ID,
        mailbox: "INBOX",
        clientUser: BOB_USER,
        threadKey: BOB_MSG_ID,
      },
    ])
    .returning({
      id: email_messages.id,
      messageId: email_messages.messageId,
    });
  for (const row of inserted) {
    if (row.messageId === ROOT_ID) rootMessageId = row.id;
    else if (row.messageId === REPLY_ID) replyMessageId = row.id;
    else if (row.messageId === BOB_MSG_ID) bobMessageId = row.id;
  }
  if (!rootMessageId || !replyMessageId || !bobMessageId)
    throw new Error("S6 seed: message insert failed");

  registerRecordingFactory();
});

afterAll(async () => {
  registerSmtpTransportFactory(null);
  registerSmtpAccessTokenProvider(null);
  if (!hasDatabase) return;
  const db = getDb();
  await db
    .delete(email_messages)
    .where(inArray(email_messages.clientUser, [ALICE_USER, BOB_USER, ALICE_OAUTH_USER]));
  await db
    .delete(email_credentials_to_users)
    .where(
      inArray(email_credentials_to_users.emailCredentialsId, [
        aliceCredentialId,
        bobCredentialId,
        oauthCredentialId,
      ]),
    );
  await db
    .delete(email_credentials)
    .where(inArray(email_credentials.id, [aliceCredentialId, bobCredentialId, oauthCredentialId]));
  await db.delete(users).where(inArray(users.id, [alice, bob, carol, erin]));
});

afterEach(() => {
  recorded = [];
  // Env stubs (the fallback tests) are per-test; unstubbing restores
  // the real environment.
  vi.unstubAllEnvs();
});

describe.skipIf(!hasDatabase)("emailRouter S6 send", () => {
  const aliceCaller = () => caller(alice);

  it("sends and persists the Sent row; the fake transport received the composed message", async () => {
    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["client@example.com"],
      subject: "S6 wycena",
      html: "<p>Wycena w załączniku.</p>",
      text: "Wycena w załączniku.",
    });

    // ── Sent-row persistence (§3.2) ──
    expect(sent.mailbox).toBe("Sent");
    expect(sent.clientUser).toBe(ALICE_USER);
    expect(sent.seen).toBe(true); // a sent message is read
    expect(sent.messageUid).toBeNull(); // DB-side row — no uid
    expect(sent.uidValidity).toBeNull();
    expect(sent.from).toBe(ALICE_USER);
    expect(sent.to).toBe("client@example.com");
    expect(sent.subject).toBe("S6 wycena");
    expect(sent.html).toBe("<p>Wycena w załączniku.</p>");
    expect(sent.text).toBe("Wycena w załączniku.");
    expect(sent.date).toBeInstanceOf(Date);
    expect(sent.inReplyTo).toBeNull();
    expect(sent.messageReferences).toBeNull();
    // thread_key RECOMPUTED at send (S5 handoff): a new message keys
    // on its own Message-ID — never a placeholder.
    expect(sent.messageId).toMatch(/^<[0-9a-f-]{36}@example\.invalid>$/);
    expect(sent.threadKey).toBe(sent.messageId);
    expect(sent.createdById).toBe(alice);

    // The row is really in the DB and readable through the S2/S5 read API.
    const db = getDb();
    const [row] = await db
      .select()
      .from(email_messages)
      .where(eq(email_messages.id, sent.id));
    expect(row?.mailbox).toBe("Sent");

    // ── The fake transport received recipients + headers ──
    expect(recorded).toHaveLength(1);
    const { options, data } = firstSend();
    expect(options).toMatchObject({
      host: "smtp.example.invalid",
      port: 465,
      secure: true,
      auth: { user: ALICE_USER, pass: "s6-secret" },
    });
    expect(data).toMatchObject({
      from: ALICE_USER,
      to: "client@example.com",
      subject: "S6 wycena",
      html: "<p>Wycena w załączniku.</p>",
      text: "Wycena w załączniku.",
      messageId: sent.messageId,
    });
    expect(data.inReplyTo).toBeUndefined();
    expect(data.references).toBeUndefined();
  });

  it("builds reply headers per the S5 handoff rule and joins the target thread", async () => {
    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "Re: S6 kampania — root",
      html: "<p>Doprecyzowanie.</p>",
      replyToMessageId: replyMessageId,
    });

    // ── Wire headers: References = target chain + target's Message-ID;
    //    In-Reply-To = target's Message-ID. ──
    expect(recorded).toHaveLength(1);
    expect(firstSend().data.inReplyTo).toBe(REPLY_ID);
    expect(firstSend().data.references).toEqual([ROOT_ID, REPLY_ID]);

    // ── Sent row mirrors the headers; thread_key = first reference ──
    expect(sent.inReplyTo).toBe(REPLY_ID);
    expect(sent.messageReferences).toBe(`${ROOT_ID} ${REPLY_ID}`);
    expect(sent.threadKey).toBe(THREAD_KEY); // firstReference(newReferences)
    expect(sent.messageId).not.toBe(REPLY_ID); // a NEW message, its own ID

    // ── The thread now contains the sent reply (S5 read surface) ──
    const members = await emailMessageService.getThread(THREAD_KEY, [ALICE_USER]);
    expect(members.map((m) => m.id)).toContain(sent.id);
    expect(members.every((m) => m.threadKey === THREAD_KEY)).toBe(true);
  });

  it("hides reply targets: foreign / unknown / credential-less callers => NOT_FOUND", async () => {
    // Bob cannot reply into alice's thread (existence hiding).
    await expect(
      caller(bob).send({
        credentialId: bobCredentialId,
        to: ["jan@example.com"],
        subject: "Re: stolen",
        html: "<p>x</p>",
        replyToMessageId: replyMessageId,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Unknown target.
    await expect(
      aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "Re: ghost",
        html: "<p>x</p>",
        replyToMessageId: 999_999_999,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Erin has no credential at all.
    await expect(
      caller(erin).send({
        credentialId: aliceCredentialId,
        to: ["jan@example.com"],
        subject: "Re: ghost",
        html: "<p>x</p>",
        replyToMessageId: replyMessageId,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Nothing was sent or persisted by any denial (Bob's only row is
    // the seeded INBOX fixture — hence the mailbox='Sent' filter).
    expect(recorded).toHaveLength(0);
    const bobSends = await sentRowsFor(BOB_USER);
    expect(bobSends).toHaveLength(0);
  });

  it("rejects bad payloads at the zod boundary (BAD_REQUEST, no send)", async () => {
    const base = {
      credentialId: aliceCredentialId,
      to: ["client@example.com"],
      subject: "S6 bad",
    };
    // Malformed recipient.
    await expect(
      aliceCaller().send({ ...base, to: ["not-an-email"], html: "<p>x</p>" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // No body alternative.
    await expect(
      aliceCaller().send({ ...base, html: "   " }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // Joined recipients past varchar(255).
    const longAddresses = Array.from(
      { length: 10 },
      (_, i) => `${"a".repeat(24)}${i}@example.com`,
    );
    await expect(
      aliceCaller().send({ ...base, to: longAddresses, html: "<p>x</p>" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // Subject past the column width.
    await expect(
      aliceCaller().send({
        ...base,
        subject: "x".repeat(256),
        html: "<p>x</p>",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(recorded).toHaveLength(0);
  });

  it("denies unauthorized senders: foreign credential => NOT_FOUND, normal role => FORBIDDEN", async () => {
    // Bob reaching for alice's credential (assignment check).
    await expect(
      caller(bob).send({
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S6 forged",
        html: "<p>x</p>",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Erin has no credential at all.
    await expect(
      caller(erin).send({
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S6 forged",
        html: "<p>x</p>",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Carol — the employeeProcedure gate.
    await expect(
      caller(carol, "normal").send({
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S6 forged",
        html: "<p>x</p>",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(recorded).toHaveLength(0);
  });

  it("fails with PRECONDITION_FAILED when no SMTP is configured (§8 risk 3)", async () => {
    // Bob's credential has no smtp_* columns; the env fallback is
    // explicitly stubbed OFF so no ambient EMAIL_SERVER_* leaks in.
    vi.stubEnv("EMAIL_SERVER_HOST", undefined);
    await expect(
      caller(bob).send({
        credentialId: bobCredentialId,
        to: ["client@example.com"],
        subject: "S6 unconfigured",
        html: "<p>x</p>",
      }),
    ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    // Nothing sent, nothing persisted (mailbox='Sent' filter — see
    // sentRowsFor).
    expect(recorded).toHaveLength(0);
    const sentRows = await sentRowsFor(BOB_USER);
    expect(sentRows).toHaveLength(0);
  });

  it("falls back to the app-level EMAIL_SERVER_* transport (§8 risk 3)", async () => {
    vi.stubEnv("EMAIL_SERVER_HOST", "smtp.fallback.invalid");
    vi.stubEnv("EMAIL_SERVER_PORT", "587");
    vi.stubEnv("EMAIL_SERVER_USER", "fallback-user");
    vi.stubEnv("EMAIL_SERVER_PASSWORD", "fallback-pass");
    vi.stubEnv("EMAIL_FROM", "ERP <no-reply@bluevoid.example>");

    const sent = await caller(bob).send({
      credentialId: bobCredentialId,
      to: ["client@example.com"],
      subject: "S6 fallback",
      text: "Fallback body.",
    });

    expect(recorded).toHaveLength(1);
    expect(firstSend().options).toMatchObject({
      host: "smtp.fallback.invalid",
      port: 587,
      secure: false,
      auth: { user: "fallback-user", pass: "fallback-pass" },
    });
    // From = EMAIL_FROM through the app-level relay (recorded decision).
    expect(firstSend().data.from).toBe("ERP <no-reply@bluevoid.example>");
    // The Sent row still belongs to the credential's account.
    expect(sent.clientUser).toBe(BOB_USER);
    expect(sent.from).toBe("ERP <no-reply@bluevoid.example>");
    expect(sent.mailbox).toBe("Sent");
  });

  it("uses XOAUTH2 for oauth2 credentials via the registered provider (§5.3 step 3)", async () => {
    let askedFor = -1;
    registerSmtpAccessTokenProvider(async (credentialId) => {
      askedFor = credentialId;
      return "s6-access-token";
    });
    try {
      const sent = await aliceCaller().send({
        credentialId: oauthCredentialId,
        to: ["client@example.com"],
        subject: "S6 oauth2",
        html: "<p>OAuth2 body.</p>",
      });
      expect(askedFor).toBe(oauthCredentialId);
      expect(recorded).toHaveLength(1);
      expect(firstSend().options.auth).toEqual({
        type: "OAuth2",
        user: ALICE_OAUTH_USER,
        accessToken: "s6-access-token",
      });
      expect(firstSend().options.host).toBe("smtp.gmail.example.invalid");
      expect(sent.clientUser).toBe(ALICE_OAUTH_USER);

      // Without the provider (S11 not mounted), the same credential
      // fails loudly — never a silent empty-password login.
      registerSmtpAccessTokenProvider(null);
      await expect(
        aliceCaller().send({
          credentialId: oauthCredentialId,
          to: ["client@example.com"],
          subject: "S6 oauth2 no provider",
          html: "<p>x</p>",
        }),
      ).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
      expect(recorded).toHaveLength(1); // only the successful send recorded
    } finally {
      registerSmtpAccessTokenProvider(null);
    }
  });

  it("fails the send (and persists nothing) when the SMTP transport fails", async () => {
    registerSmtpTransportFactory(() => ({
      async sendMail() {
        throw new Error("ECONNECTION: smtp.example.invalid connection refused");
      },
    }));
    try {
      const before = await sentRowsFor(ALICE_USER);
      await expect(
        aliceCaller().send({
          credentialId: aliceCredentialId,
          to: ["client@example.com"],
          subject: "S6 failing",
          html: "<p>x</p>",
        }),
      ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });

      // Sanitized client message — no credential material, no raw error.
      try {
        await aliceCaller().send({
          credentialId: aliceCredentialId,
          to: ["client@example.com"],
          subject: "S6 failing",
          html: "<p>x</p>",
        });
        expect.unreachable();
      } catch (error) {
        const message = (error as { message?: string }).message ?? "";
        expect(message).not.toContain("s6-secret");
        expect(message).not.toContain("ECONNECTION");
      }

      // SMTP first, Sent row second (recorded order): a failed send
      // leaves NO Sent row.
      const after = await sentRowsFor(ALICE_USER);
      expect(after).toHaveLength(before.length);
      expect(after.some((row) => row.subject === "S6 failing")).toBe(false);
    } finally {
      registerRecordingFactory();
    }
  });
});