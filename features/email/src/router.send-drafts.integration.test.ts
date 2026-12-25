// Integration tests for the step 6.4 S7 send-consumes-draft wiring
// against a REAL Postgres: `email.send` with `draftId` — the draft
// resolves + validates BEFORE the SMTP send (foreign/unknown/non-draft
// => NOT_FOUND, nothing sent, nothing deleted), the sent reply inherits
// the draft's stored threading columns when no explicit
// replyToMessageId is given (an explicit target always wins), the Sent
// row keys on its own Message-ID (a consumed draft NEVER carries its
// key into the sent message — S5 handoff), and the draft row is
// consumed (deleted, FK-ordered) after the Sent row persists — with the
// best-effort contract proven both ways (SMTP failure => draft stays).
//
// GATED (plan §7 DB-skip convention, features/email imap.test.ts
// precedent): every test skips unless DATABASE_URL points at a
// MIGRATED throwaway database, so the offline battery (`pnpm test`
// from the repo root) never touches a database. Driver used for the
// stage proof (recorded in the S7 commit + stage report):
//
//   docker run -d --name email-s7-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55446:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s7-proof psql -U postgres -c 'CREATE DATABASE email_s7_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55446/email_s7_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55446/email_s7_test \
//     pnpm --filter @bluevoid/email test
//
// NEVER a real mail server: the SMTP side rides the injected fake
// transport factory seam (the plan's S6/S7 proof convention —
// recording fake, zero sockets); drafts are created through the REAL
// `emailMessageService.saveDraft` (the compose/autosave upsert) so the
// suite proves the two surfaces interoperate, not a fixture stand-in.
//
// Fixtures are RUN-namespaced (like the S2–S6 suites) so repeated runs
// never collide; afterAll removes every row the file created.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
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
  registerSmtpTransportFactory,
  type ResolvedSmtpTransportOptions,
} from "./smtp";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s7-alice-${RUN}`; // employee WITH smtp-configured credentials
const bob = `s7-bob-${RUN}`; // employee — the foreign-draft holder
const carol = `s7-carol-${RUN}`; // normal role — role-gate denial
const erin = `s7-erin-${RUN}`; // employee WITHOUT any credential
const ALICE_USER = `s7-alice-imap-${RUN}@example.invalid`;
const BOB_USER = `s7-bob-imap-${RUN}@example.invalid`;

const ROOT_ID = `<s7-thread-root-${RUN}@fake.local>`;
const REPLY_ID = `<s7-thread-reply-${RUN}@fake.local>`;
const THREAD_KEY = ROOT_ID;

type Caller = ReturnType<typeof emailRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailRouter.createCaller({ session: { user: { id: userId, role } } });

let aliceCredentialId = 0;
let bobCredentialId = 0;
let rootMessageId = 0;
let replyMessageId = 0;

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

/** The single recorded send — throws (test failure) when none was recorded. */
function firstSend(): RecordedSend {
  const send = recorded[0];
  if (!send) throw new Error("expected exactly one recorded send");
  return send;
}

/** Does the Drafts row with this id still exist (direct DB read)? */
async function draftRowExists(id: number): Promise<boolean> {
  const [row] = await getDb()
    .select({ id: email_messages.id })
    .from(email_messages)
    .where(
      and(
        eq(email_messages.id, id),
        eq(email_messages.mailbox, "Drafts"),
      ),
    );
  return Boolean(row);
}

/** The Drafts row count for one account. */
async function draftCountFor(clientUser: string): Promise<number> {
  const rows = await getDb()
    .select({ id: email_messages.id })
    .from(email_messages)
    .where(
      and(
        eq(email_messages.clientUser, clientUser),
        eq(email_messages.mailbox, "Drafts"),
      ),
    );
  return rows.length;
}

/** Send-row count for one account (Sent mailbox). */
async function sentCountFor(clientUser: string): Promise<number> {
  const rows = await getDb()
    .select({ id: email_messages.id })
    .from(email_messages)
    .where(
      and(
        eq(email_messages.clientUser, clientUser),
        eq(email_messages.mailbox, "Sent"),
      ),
    );
  return rows.length;
}

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "S7 Alice", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "S7 Bob", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "S7 Carol", email: `${carol}@example.com`, role: "normal" },
    { id: erin, name: "S7 Erin", email: `${erin}@example.com`, role: "employee" },
  ]);

  const [aCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_USER,
      protocol: "imap",
      password: "s7-secret",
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
      password: "s7-secret-2",
      authType: "password",
      smtpHost: "smtp.example.invalid",
      smtpPort: 465,
      smtpSecure: true,
    })
    .returning();
  if (!aCred || !bCred) throw new Error("S7 seed: credentials insert failed");
  aliceCredentialId = aCred.id;
  bobCredentialId = bCred.id;

  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    { emailCredentialsId: bobCredentialId, userId: bob },
  ]);

  // The thread fixture for the carry-rule tests — a 2-message thread
  // (root + reply carrying the chain) under alice's account, mirroring
  // the S6 suite's shape.
  const inserted = await db
    .insert(email_messages)
    .values([
      {
        subject: "S7 kampania — root",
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
        subject: "Re: S7 kampania — root",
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
    ])
    .returning({
      id: email_messages.id,
      messageId: email_messages.messageId,
    });
  for (const row of inserted) {
    if (row.messageId === ROOT_ID) rootMessageId = row.id;
    else if (row.messageId === REPLY_ID) replyMessageId = row.id;
  }
  if (!rootMessageId || !replyMessageId)
    throw new Error("S7 seed: message insert failed");

  registerRecordingFactory();
});

afterAll(async () => {
  registerSmtpTransportFactory(null);
  if (!hasDatabase) return;
  const db = getDb();
  await db
    .delete(email_messages)
    .where(inArray(email_messages.clientUser, [ALICE_USER, BOB_USER]));
  await db
    .delete(email_credentials_to_users)
    .where(
      inArray(email_credentials_to_users.emailCredentialsId, [
        aliceCredentialId,
        bobCredentialId,
      ]),
    );
  await db
    .delete(email_credentials)
    .where(inArray(email_credentials.id, [aliceCredentialId, bobCredentialId]));
  await db.delete(users).where(inArray(users.id, [alice, bob, carol, erin]));
});

afterEach(() => {
  recorded = [];
});

describe.skipIf(!hasDatabase)("emailRouter S7 send-consumes-draft", () => {
  const aliceCaller = () => caller(alice);

  it("consumes the draft on send: Sent row persisted, draft gone, own Message-ID key", async () => {
    // A plain (keyless, unthreaded) draft through the REAL compose upsert.
    const draft = await emailMessageService.saveDraft({
      currentUserId: alice,
      credentialId: aliceCredentialId,
      to: ["client@example.com"],
      subject: "S7 wycena — robocza",
      html: "<p>Wycena gotowa.</p>",
      text: "Wycena gotowa.",
    });
    expect(draft.mailbox).toBe("Drafts");
    const before = await draftCountFor(ALICE_USER);
    const sentBefore = await sentCountFor(ALICE_USER);

    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["client@example.com"],
      subject: "S7 wycena — robocza",
      html: "<p>Wycena gotowa.</p>",
      text: "Wycena gotowa.",
      draftId: draft.id,
    });

    // ── The message went out over the fake transport ──
    expect(recorded).toHaveLength(1);
    expect(firstSend().data).toMatchObject({
      to: "client@example.com",
      subject: "S7 wycena — robocza",
      messageId: sent.messageId,
    });

    // ── The Sent row persists (§3.2) — with its OWN Message-ID key ──
    // (a consumed draft never carries its key into the sent message;
    // an unthreaded draft keys on its subject — the sent row must NOT
    // inherit that subject-derived key, S5 handoff rule)
    expect(sent.mailbox).toBe("Sent");
    expect(sent.clientUser).toBe(ALICE_USER);
    expect(sent.messageId).toMatch(/^<[0-9a-f-]{36}@example\.invalid>$/);
    expect(sent.threadKey).toBe(sent.messageId);
    expect(sent.inReplyTo).toBeNull();
    expect(sent.messageReferences).toBeNull();

    // ── The draft row is consumed (§4.4: "sending deletes the draft
    //    row") — and a late autosave against the consumed id 404s ──
    expect(await draftRowExists(draft.id)).toBe(false);
    expect(await draftCountFor(ALICE_USER)).toBe(before - 1);
    expect(await sentCountFor(ALICE_USER)).toBe(sentBefore + 1);
    await expect(
      emailMessageService.saveDraft({
        currentUserId: alice,
        id: draft.id,
        credentialId: aliceCredentialId,
        subject: "S7 late autosave",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("the sent reply inherits the draft's stored threading (the §4.4 carry)", async () => {
    // The compose reply draft: saved WITH the reply target, so
    // saveDraft stored inReplyTo/messageReferences + the first-
    // reference thread key (the carry rule's first half).
    const draft = await emailMessageService.saveDraft({
      currentUserId: alice,
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "Re: S7 kampania — root",
      html: "<p>Doprecyzowanie z drafts.</p>",
      replyToMessageId: replyMessageId,
    });
    // The draft carries the target chain + the target's Message-ID.
    expect(draft.inReplyTo).toBe(REPLY_ID);
    expect(draft.messageReferences).toBe(`${ROOT_ID} ${REPLY_ID}`);
    expect(draft.threadKey).toBe(THREAD_KEY);

    // Send consumes the draft — WITHOUT an explicit replyToMessageId.
    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "Re: S7 kampania — root",
      html: "<p>Doprecyzowanie z drafts.</p>",
      draftId: draft.id,
    });

    // ── Wire headers inherited from the draft's stored columns ──
    expect(recorded).toHaveLength(1);
    expect(firstSend().data.inReplyTo).toBe(REPLY_ID);
    expect(firstSend().data.references).toEqual([ROOT_ID, REPLY_ID]);

    // ── Sent row mirrors the carry; thread_key = first reference, so
    //    the reply lands IN the existing thread (S5 read surface) ──
    expect(sent.inReplyTo).toBe(REPLY_ID);
    expect(sent.messageReferences).toBe(`${ROOT_ID} ${REPLY_ID}`);
    expect(sent.threadKey).toBe(THREAD_KEY);
    expect(sent.messageId).not.toBe(REPLY_ID); // a NEW message, its own ID
    const members = await emailMessageService.getThread(THREAD_KEY, [
      ALICE_USER,
    ]);
    expect(members.map((m) => m.id)).toContain(sent.id);

    // ── Draft consumed ──
    expect(await draftRowExists(draft.id)).toBe(false);
  });

  it("an explicit replyToMessageId wins over the draft's stored threading", async () => {
    // Draft threaded to the REPLY (chain: root -> reply).
    const draft = await emailMessageService.saveDraft({
      currentUserId: alice,
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "Re: S7 kampania — root",
      html: "<p>Nowa odpowiedź.</p>",
      replyToMessageId: replyMessageId,
    });
    expect(draft.inReplyTo).toBe(REPLY_ID);

    // Send overrides: answer the ROOT instead. The explicit target's
    // headers (In-Reply-To = ROOT_ID, References = [ROOT_ID]) must win
    // over the draft's stored (REPLY_ID / "ROOT REPLY").
    const sent = await aliceCaller().send({
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "Re: S7 kampania — root",
      html: "<p>Nowa odpowiedź.</p>",
      draftId: draft.id,
      replyToMessageId: rootMessageId,
    });

    expect(firstSend().data.inReplyTo).toBe(ROOT_ID);
    expect(firstSend().data.references).toEqual([ROOT_ID]);
    expect(sent.inReplyTo).toBe(ROOT_ID);
    expect(sent.messageReferences).toBe(ROOT_ID);
    expect(sent.threadKey).toBe(ROOT_ID);
    // The draft is consumed either way — the override changes headers,
    // not the consumption contract.
    expect(await draftRowExists(draft.id)).toBe(false);
  });

  it("an SMTP failure leaves the draft intact (best-effort consumption)", async () => {
    registerSmtpTransportFactory(() => ({
      async sendMail() {
        throw new Error("ECONNECTION: smtp.example.invalid connection refused");
      },
    }));
    try {
      const draft = await emailMessageService.saveDraft({
        currentUserId: alice,
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S7 nie wysłane",
        html: "<p>Zostaje w Drafts.</p>",
      });
      const before = await draftCountFor(ALICE_USER);
      // Earlier tests in this file already sent — the contract is
      // "no NEW Sent row", not an empty Sent folder.
      const sentBefore = await sentCountFor(ALICE_USER);

      await expect(
        aliceCaller().send({
          credentialId: aliceCredentialId,
          to: ["client@example.com"],
          subject: "S7 nie wysłane",
          html: "<p>Zostaje w Drafts.</p>",
          draftId: draft.id,
        }),
      ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });

      // The send failed => nothing consumed: the draft is still there
      // (the user can fix + retry — no silent draft loss), no Sent row.
      expect(await draftRowExists(draft.id)).toBe(true);
      expect(await draftCountFor(ALICE_USER)).toBe(before);
      expect(await sentCountFor(ALICE_USER)).toBe(sentBefore);
    } finally {
      registerRecordingFactory();
    }
  });

  it("foreign / unknown / non-draft draftId => NOT_FOUND, nothing sent or deleted", async () => {
    // Alice's draft + bob's own draft for the scoping cases.
    const aliceDraft = await emailMessageService.saveDraft({
      currentUserId: alice,
      credentialId: aliceCredentialId,
      subject: "S7 alice draft",
      html: "<p>x</p>",
    });
    const bobDraft = await emailMessageService.saveDraft({
      currentUserId: bob,
      credentialId: bobCredentialId,
      subject: "S7 bob draft",
      html: "<p>y</p>",
    });
    // Baselines for the "nothing sent" deltas (earlier tests sent).
    const sentAliceBefore = await sentCountFor(ALICE_USER);
    const sentBobBefore = await sentCountFor(BOB_USER);

    // Bob reaching for alice's draft under HIS credential — the draft
    // must not resolve under his scoping (existence hidden).
    await expect(
      caller(bob).send({
        credentialId: bobCredentialId,
        to: ["client@example.com"],
        subject: "S7 forged",
        html: "<p>x</p>",
        draftId: aliceDraft.id,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Unknown draft id.
    await expect(
      aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S7 ghost",
        html: "<p>x</p>",
        draftId: 999_999_999,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Alice's INBOX row — NOT a draft: the id must not consume it.
    await expect(
      aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S7 hijack",
        html: "<p>x</p>",
        draftId: rootMessageId,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Erin has no credential at all (the credential gate fires first).
    await expect(
      caller(erin).send({
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S7 forged",
        html: "<p>x</p>",
        draftId: aliceDraft.id,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Carol — the employeeProcedure gate.
    await expect(
      caller(carol, "normal").send({
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S7 forged",
        html: "<p>x</p>",
        draftId: aliceDraft.id,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Nothing was sent or deleted by any denial: both drafts survive,
    // the INBOX fixture survives, no NEW Sent rows, zero wire sends
    // (earlier tests in this file already sent — count deltas).
    expect(recorded).toHaveLength(0);
    expect(await draftRowExists(aliceDraft.id)).toBe(true);
    expect(await draftRowExists(bobDraft.id)).toBe(true);
    expect(await draftRowExists(rootMessageId)).toBe(false); // INBOX, never Drafts
    const [rootAfter] = await getDb()
      .select({ mailbox: email_messages.mailbox })
      .from(email_messages)
      .where(eq(email_messages.id, rootMessageId));
    expect(rootAfter?.mailbox).toBe("INBOX");
    expect(await sentCountFor(ALICE_USER)).toBe(sentAliceBefore);
    expect(await sentCountFor(BOB_USER)).toBe(sentBobBefore);
  });

  it("rejects a malformed draftId at the zod boundary (BAD_REQUEST, no send)", async () => {
    await expect(
      aliceCaller().send({
        credentialId: aliceCredentialId,
        to: ["client@example.com"],
        subject: "S7 bad draft id",
        html: "<p>x</p>",
        draftId: 0,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(recorded).toHaveLength(0);
  });
});