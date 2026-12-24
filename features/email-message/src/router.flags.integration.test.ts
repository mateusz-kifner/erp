// Integration tests for the step 6.4 S3 flag mutations + bulk actions
// against a REAL Postgres: setSeen/setStarred/bulkAction (seen/unseen/
// star/unstar/trash/move), the credential-scoping rule (existence-
// hiding NOT_FOUND for foreign/unknown ids, partial bulk applies to
// the accessible subset), the employeeProcedure gate, duplicate-id
// collapse, and the best-effort serverOps seam — proven with a SPY
// delegate (registered here, unregistered after): the DB mutation is
// the contract, the delegate receives the uid-bearing targets with the
// SOURCE mailbox, and a throwing delegate never fails the mutation.
//
// The IMAP wire itself (STORE/MOVE + the uid_validity guard) is proven
// offline in features/email/src/imap/flags.test.ts against the fake
// IMAP server; this file proves the service/router half without any
// server.
//
// GATED (plan §7 DB-skip convention): every test skips unless
// DATABASE_URL points at a MIGRATED throwaway database. Driver used
// for the stage proof (recorded in the S3 commit + stage report):
//
//   docker run -d --name email-s3-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55442:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s3-proof psql -U postgres -c 'CREATE DATABASE email_s3_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55442/email_s3_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55442/email_s3_test \
//     pnpm --filter @bluevoid/email-message test
//
// Fixtures are RUN-namespaced (the router.integration.test.ts
// precedent); afterAll removes every row the file created and
// unregisters the spy.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { getDb } from "@bluevoid/db";
import {
  email_credentials,
  email_credentials_to_users,
  email_messages,
  users,
} from "@bluevoid/db";
import {
  registerEmailMessageServerOps,
  type EmailServerOpTarget,
} from "./serverOps";

import { emailMessageRouter } from "./router";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s3-alice-${RUN}`; // employee WITH a credential
const bob = `s3-bob-${RUN}`; // employee, a DIFFERENT credential
const carol = `s3-carol-${RUN}`; // normal role — role-gate denial
const erin = `s3-erin-${RUN}`; // employee WITHOUT any credential
const ALICE_IMAP = `s3-alice-imap-${RUN}@example.invalid`;
const BOB_IMAP = `s3-bob-imap-${RUN}@example.invalid`;
// The seed's coherence constant (plan §3.1 guard value).
const UID_VALIDITY = 1_767_225_600;

type Caller = ReturnType<typeof emailMessageRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailMessageRouter.createCaller({ session: { user: { id: userId, role } } });

// --- spy delegate ----------------------------------------------------------

interface SpyCall {
  op: "storeFlags" | "moveMessages";
  targets: EmailServerOpTarget[];
  /** storeFlags: the changes object; moveMessages: the destination. */
  payload: unknown;
}
let spyCalls: SpyCall[] = [];
const recordSpyCall = (call: SpyCall) => {
  spyCalls.push(call);
};

// --- fixture ids (cleanup) --------------------------------------------------

let aliceCredentialId = 0;
let bobCredentialId = 0;
const messageIds: number[] = [];
const m = {
  // alice INBOX, uid + validity — the fully-addressable row.
  inbox1: 0,
  // alice INBOX, uid + validity, seen from the start.
  inbox2: 0,
  // alice Sent, NO uid (DB-side row, plan §3.2) — DB-only mutation.
  sentNoUid: 0,
  // alice INBOX, uid but NO stored validity (unsynced row) — DB-only.
  inboxNoValidity: 0,
  // bob INBOX — the scoping denial proof.
  bobInbox: 0,
};

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "S3 Alice", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "S3 Bob", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "S3 Carol", email: `${carol}@example.com`, role: "normal" },
    { id: erin, name: "S3 Erin", email: `${erin}@example.com`, role: "employee" },
  ]);

  const [aliceCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_IMAP,
      protocol: "imap",
      password: "s3-secret",
    })
    .returning();
  const [bobCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: BOB_IMAP,
      protocol: "imap",
      password: "s3-secret-2",
    })
    .returning();
  if (!aliceCred || !bobCred) throw new Error("S3 seed: credentials insert failed");
  aliceCredentialId = aliceCred.id;
  bobCredentialId = bobCred.id;
  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    { emailCredentialsId: bobCredentialId, userId: bob },
  ]);

  const inserted = await db
    .insert(email_messages)
    .values([
      {
        subject: "S3 flag target one",
        from: "jan@example.com",
        to: ALICE_IMAP,
        date: new Date("2026-12-20T09:00:00.000Z"),
        text: "First.",
        messageId: "<s3-one@fake.local>",
        messageUid: 101,
        uidValidity: UID_VALIDITY,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: false,
        starred: false,
      },
      {
        subject: "S3 flag target two",
        from: "jan@example.com",
        to: ALICE_IMAP,
        date: new Date("2026-12-21T09:00:00.000Z"),
        text: "Second.",
        messageId: "<s3-two@fake.local>",
        messageUid: 102,
        uidValidity: UID_VALIDITY,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: true,
        starred: false,
      },
      {
        subject: "S3 db-side sent row",
        from: ALICE_IMAP,
        to: "jan@example.com",
        date: new Date("2026-12-19T09:00:00.000Z"),
        text: "No uid here.",
        messageId: "<s3-sent@fake.local>",
        messageUid: null,
        uidValidity: null,
        mailbox: "Sent",
        clientUser: ALICE_IMAP,
        seen: false,
      },
      {
        subject: "S3 unsynced row",
        from: "jan@example.com",
        to: ALICE_IMAP,
        date: new Date("2026-12-18T09:00:00.000Z"),
        text: "No validity here.",
        messageId: "<s3-nov@fake.local>",
        messageUid: 103,
        uidValidity: null,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: false,
      },
      {
        subject: "S3 bob private",
        from: "bob@example.com",
        to: BOB_IMAP,
        date: new Date("2026-12-22T09:00:00.000Z"),
        text: "Bob only.",
        messageId: "<s3-bob@fake.local>",
        messageUid: 201,
        uidValidity: UID_VALIDITY,
        mailbox: "INBOX",
        clientUser: BOB_IMAP,
        seen: false,
      },
    ])
    .returning({ id: email_messages.id, subject: email_messages.subject });
  for (const row of inserted) {
    messageIds.push(row.id);
    if (row.subject === "S3 flag target one") m.inbox1 = row.id;
    else if (row.subject === "S3 flag target two") m.inbox2 = row.id;
    else if (row.subject === "S3 db-side sent row") m.sentNoUid = row.id;
    else if (row.subject === "S3 unsynced row") m.inboxNoValidity = row.id;
    else m.bobInbox = row.id;
  }
  if (
    m.inbox1 === 0 ||
    m.inbox2 === 0 ||
    m.sentNoUid === 0 ||
    m.inboxNoValidity === 0 ||
    m.bobInbox === 0
  )
    throw new Error("S3 seed: message insert failed");

  // The spy stands in for the registered IMAP implementation (the real
  // one is wired at the root router; here the seam itself is the proof
  // target).
  registerEmailMessageServerOps({
    async storeFlags(targets, changes) {
      recordSpyCall({ op: "storeFlags", targets, payload: changes });
    },
    async moveMessages(targets, destination) {
      recordSpyCall({ op: "moveMessages", targets, payload: destination });
    },
  });
});

afterAll(async () => {
  registerEmailMessageServerOps(null);
  if (!hasDatabase) return;
  const db = getDb();
  if (messageIds.length > 0) {
    await db
      .delete(email_messages)
      .where(inArray(email_messages.id, messageIds));
  }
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

describe.skipIf(!hasDatabase)("emailMessageRouter S3 flags + bulk actions", () => {
  const aliceCaller = () => caller(alice);

  async function row(id: number) {
    const db = getDb();
    const [found] = await db
      .select()
      .from(email_messages)
      .where(inArray(email_messages.id, [id]));
    return found;
  }

  it("setSeen flips the flag and calls the seam with the uid target", async () => {
    spyCalls = [];
    const updated = await aliceCaller().setSeen({ id: m.inbox1, seen: true });
    expect(updated.seen).toBe(true);
    expect((await row(m.inbox1))?.seen).toBe(true);
    expect(spyCalls).toEqual([
      {
        op: "storeFlags",
        targets: [
          {
            clientUser: ALICE_IMAP,
            mailbox: "INBOX",
            uid: 101,
            uidValidity: UID_VALIDITY,
          },
        ],
        payload: { seen: true },
      },
    ]);
  });

  it("setStarred flips the flag (independent of seen)", async () => {
    spyCalls = [];
    const updated = await aliceCaller().setStarred({
      id: m.inbox2,
      starred: true,
    });
    expect(updated.starred).toBe(true);
    expect(updated.seen).toBe(true); // untouched
    expect(spyCalls).toEqual([
      {
        op: "storeFlags",
        targets: [
          {
            clientUser: ALICE_IMAP,
            mailbox: "INBOX",
            uid: 102,
            uidValidity: UID_VALIDITY,
          },
        ],
        payload: { starred: true },
      },
    ]);
  });

  it("rows without uid or without a stored validity mutate DB-only (no seam call)", async () => {
    spyCalls = [];
    const sent = await aliceCaller().setSeen({ id: m.sentNoUid, seen: true });
    expect(sent.seen).toBe(true);
    const unsynced = await aliceCaller().setStarred({
      id: m.inboxNoValidity,
      starred: true,
    });
    expect(unsynced.starred).toBe(true);
    expect(spyCalls).toEqual([]);
  });

  it("bulkAction applies to the accessible subset and hides the rest", async () => {
    spyCalls = [];
    const result = await aliceCaller().bulkAction({
      op: "seen",
      ids: [m.inbox1, m.inbox2, m.sentNoUid, m.bobInbox, 2_000_000_000],
    });
    // alice's three rows updated; bob's row and the unknown id are
    // silently excluded (existence hiding — no partial-error leak).
    expect(result).toEqual({ updated: 3 });
    expect((await row(m.bobInbox))?.seen).toBe(false);
    // Seam targets: only the uid-bearing rows (the Sent row has none).
    // inbox1 was ALREADY seen (first test) — the STORE is still issued
    // (idempotent convergence, recorded decision).
    expect(spyCalls).toHaveLength(1);
    const [call] = spyCalls;
    expect(call?.op).toBe("storeFlags");
    expect(call?.payload).toEqual({ seen: true });
    expect(call?.targets?.map((t) => t.uid).sort()).toEqual([101, 102]);
  });

  it("bulkAction trash moves the mailbox DB-side and reports the SOURCE folder to the seam", async () => {
    spyCalls = [];
    const result = await aliceCaller().bulkAction({
      op: "trash",
      ids: [m.inbox1],
    });
    expect(result).toEqual({ updated: 1 });
    expect((await row(m.inbox1))?.mailbox).toBe("Trash");
    expect(spyCalls).toEqual([
      {
        op: "moveMessages",
        targets: [
          {
            clientUser: ALICE_IMAP,
            mailbox: "INBOX", // the SOURCE folder (pre-update row)
            uid: 101,
            uidValidity: UID_VALIDITY,
          },
        ],
        payload: "Trash",
      },
    ]);
  });

  it("bulkAction move uses the given destination and skips rows already there", async () => {
    spyCalls = [];
    // inbox2 already lives in INBOX — a move "to INBOX" updates nothing
    // server-side (the row is filtered out of the targets).
    const same = await aliceCaller().bulkAction({
      op: "move",
      ids: [m.inbox2],
      mailbox: "INBOX",
    });
    expect(same).toEqual({ updated: 1 });
    expect(spyCalls).toEqual([]);

    const moved = await aliceCaller().bulkAction({
      op: "move",
      ids: [m.inbox2],
      mailbox: "Archive",
    });
    expect(moved).toEqual({ updated: 1 });
    expect((await row(m.inbox2))?.mailbox).toBe("Archive");
    expect(spyCalls).toEqual([
      {
        op: "moveMessages",
        targets: [
          {
            clientUser: ALICE_IMAP,
            mailbox: "INBOX",
            uid: 102,
            uidValidity: UID_VALIDITY,
          },
        ],
        payload: "Archive",
      },
    ]);
  });

  it("collapses duplicate ids (updated counts unique rows)", async () => {
    spyCalls = [];
    const result = await aliceCaller().bulkAction({
      op: "unstar",
      ids: [m.inboxNoValidity, m.inboxNoValidity],
    });
    expect(result).toEqual({ updated: 1 });
    expect(spyCalls).toEqual([]);
  });

  it("hides foreign/unknown ids behind NOT_FOUND (single + bulk)", async () => {
    // bob cannot touch alice's rows...
    await expect(
      caller(bob).setSeen({ id: m.inbox1, seen: true }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(bob).bulkAction({ op: "seen", ids: [m.inbox1] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // ...alice cannot touch bob's...
    await expect(
      aliceCaller().setSeen({ id: m.bobInbox, seen: true }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // ...erin has NO credential at all...
    await expect(
      caller(erin).setSeen({ id: m.inbox1, seen: true }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(erin).bulkAction({ op: "seen", ids: [m.inbox1] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // ...and unknown ids 404 the same way.
    await expect(
      aliceCaller().setSeen({ id: 2_000_000_000, seen: true }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Nothing changed.
    expect((await row(m.bobInbox))?.seen).toBe(false);
  });

  it("denies non-employees (the employeeProcedure gate)", async () => {
    await expect(
      caller(carol, "normal").setSeen({ id: m.inbox1, seen: true }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(carol, "normal").setStarred({ id: m.inbox1, starred: true }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(carol, "normal").bulkAction({ op: "seen", ids: [m.inbox1] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("a throwing delegate never fails the mutation (best-effort contract)", async () => {
    registerEmailMessageServerOps({
      async storeFlags() {
        throw new Error("imap server unreachable");
      },
      async moveMessages() {
        throw new Error("imap server unreachable");
      },
    });
    try {
      const updated = await aliceCaller().setSeen({
        id: m.inbox1,
        seen: false,
      });
      // The DB mutation committed despite the server failure...
      expect(updated.seen).toBe(false);
      expect((await row(m.inbox1))?.seen).toBe(false);
      // ...and a throwing move delegate behaves the same.
      const trashed = await aliceCaller().bulkAction({
        op: "trash",
        ids: [m.inbox2],
      });
      expect(trashed).toEqual({ updated: 1 });
      expect((await row(m.inbox2))?.mailbox).toBe("Trash");
    } finally {
      // Restore the recording spy for any later run.
      registerEmailMessageServerOps({
        async storeFlags(targets, changes) {
          recordSpyCall({ op: "storeFlags", targets, payload: changes });
        },
        async moveMessages(targets, destination) {
          recordSpyCall({ op: "moveMessages", targets, payload: destination });
        },
      });
    }
  });
});