// Integration tests for the step 6.4 S4 folder lifecycle against a
// REAL Postgres: moveMessage (Archive/Trash/Sent/IMAP path, same-folder
// no-op, unsynced DB-only rows), restore (Trash → INBOX) and
// permanentDelete (the purge: FK-ordered row + join removal, files/
// orders rows kept, partial batch with existence hiding) — plus the
// credential-scoping rule, the employeeProcedure gate and the
// best-effort serverOps seam (spy delegate: the DB mutation is the
// contract, deleteMessages receives only the uid-bearing targets with
// their SOURCE mailbox, a throwing delegate never fails the mutation).
//
// The IMAP wire itself (special-use CREATE, DELETE+EXPUNGE, the
// uid_validity guard) is proven offline in features/email/src/imap/
// move.test.ts against the fake IMAP server; this file proves the
// service/router half without any server.
//
// GATED (plan §7 DB-skip convention): every test skips unless
// DATABASE_URL points at a MIGRATED throwaway database. Driver used
// for the stage proof (recorded in the S4 commit + stage report):
//
//   docker run -d --name email-s4-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55443:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s4-proof psql -U postgres -c 'CREATE DATABASE email_s4_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55443/email_s4_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55443/email_s4_test \
//     pnpm --filter @bluevoid/email-message test
//
// Fixtures are RUN-namespaced (the router.integration.test.ts
// precedent); afterAll removes every row the file created (joins
// first — FK order) and unregisters the spy.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@bluevoid/db";
import {
  email_credentials,
  email_credentials_to_users,
  email_messages,
  files,
  orders,
  orders_to_email_messages,
  users,
} from "@bluevoid/db";
import { email_messages_to_files } from "./schema";
import {
  registerEmailMessageServerOps,
  type EmailMessageServerOps,
  type EmailServerOpTarget,
} from "./serverOps";

import { emailMessageRouter } from "./router";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s4-alice-${RUN}`; // employee WITH a credential
const bob = `s4-bob-${RUN}`; // employee, a DIFFERENT credential
const carol = `s4-carol-${RUN}`; // normal role — role-gate denial
const erin = `s4-erin-${RUN}`; // employee WITHOUT any credential
const ALICE_IMAP = `s4-alice-imap-${RUN}@example.invalid`;
const BOB_IMAP = `s4-bob-imap-${RUN}@example.invalid`;
// The seed's coherence constant (plan §3.1 guard value).
const UID_VALIDITY = 1_767_225_600;

type Caller = ReturnType<typeof emailMessageRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailMessageRouter.createCaller({ session: { user: { id: userId, role } } });

// --- spy delegate ----------------------------------------------------------

interface SpyCall {
  op: "storeFlags" | "moveMessages" | "deleteMessages";
  targets: EmailServerOpTarget[];
  /** storeFlags: the changes object; moveMessages: the destination. */
  payload: unknown;
}
let spyCalls: SpyCall[] = [];
const recordSpyCall = (call: SpyCall) => {
  spyCalls.push(call);
};
const recordingSpy = (): EmailMessageServerOps => ({
  async storeFlags(targets, changes) {
    recordSpyCall({ op: "storeFlags", targets, payload: changes });
  },
  async moveMessages(targets, destination) {
    recordSpyCall({ op: "moveMessages", targets, payload: destination });
  },
  async deleteMessages(targets) {
    recordSpyCall({ op: "deleteMessages", targets, payload: undefined });
  },
});

// --- fixture ids (cleanup) --------------------------------------------------

let aliceCredentialId = 0;
let bobCredentialId = 0;
let fileId = 0;
let orderId = 0;
const messageIds: number[] = [];
const m = {
  // alice INBOX, uid + validity — the move/restore workhorse.
  inbox1: 0,
  // alice Trash, uid + validity — the restore SOURCE.
  trash1: 0,
  // alice Sent, NO uid (DB-side row, plan §3.2) — DB-only delete.
  sentNoUid: 0,
  // alice INBOX, uid + validity, WITH a files join AND an orders join —
  // the FK-order purge proof (join rows go, files/orders rows stay).
  linked: 0,
  // alice INBOX, uid but NO stored validity (unsynced row) — DB-only.
  inboxNoValidity: 0,
  // bob INBOX — the scoping denial proof.
  bobInbox: 0,
};

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "S4 Alice", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "S4 Bob", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "S4 Carol", email: `${carol}@example.com`, role: "normal" },
    { id: erin, name: "S4 Erin", email: `${erin}@example.com`, role: "employee" },
  ]);

  const [aliceCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_IMAP,
      protocol: "imap",
      password: "s4-secret",
    })
    .returning();
  const [bobCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: BOB_IMAP,
      protocol: "imap",
      password: "s4-secret-2",
    })
    .returning();
  if (!aliceCred || !bobCred) throw new Error("S4 seed: credentials insert failed");
  aliceCredentialId = aliceCred.id;
  bobCredentialId = bobCred.id;
  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    { emailCredentialsId: bobCredentialId, userId: bob },
  ]);

  // The linked message's join payloads: one files row + one orders row
  // (both all-defaulted tables — cheap fixtures).
  const [file] = await db
    .insert(files)
    .values({ size: 123, filepath: `s4-proof/${RUN}/attachment.eml` })
    .returning({ id: files.id });
  const [order] = await db
    .insert(orders)
    .values({ name: `S4 proof order ${RUN}` })
    .returning({ id: orders.id });
  if (!file || !order) throw new Error("S4 seed: files/orders insert failed");
  fileId = file.id;
  orderId = order.id;

  const inserted = await db
    .insert(email_messages)
    .values([
      {
        subject: "S4 move target one",
        from: "jan@example.com",
        to: ALICE_IMAP,
        date: new Date("2026-12-20T09:00:00.000Z"),
        text: "First.",
        messageId: "<s4-one@fake.local>",
        messageUid: 301,
        uidValidity: UID_VALIDITY,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
      },
      {
        subject: "S4 restore source",
        from: "spam@example.com",
        to: ALICE_IMAP,
        date: new Date("2026-12-21T09:00:00.000Z"),
        text: "Trashed.",
        messageId: "<s4-trash@fake.local>",
        messageUid: 302,
        uidValidity: UID_VALIDITY,
        mailbox: "Trash",
        clientUser: ALICE_IMAP,
      },
      {
        subject: "S4 db-side sent row",
        from: ALICE_IMAP,
        to: "jan@example.com",
        date: new Date("2026-12-19T09:00:00.000Z"),
        text: "No uid here.",
        messageId: "<s4-sent@fake.local>",
        messageUid: null,
        uidValidity: null,
        mailbox: "Sent",
        clientUser: ALICE_IMAP,
      },
      {
        subject: "S4 linked message",
        from: "jan@example.com",
        to: ALICE_IMAP,
        date: new Date("2026-12-18T09:00:00.000Z"),
        text: "Has joins.",
        messageId: "<s4-linked@fake.local>",
        messageUid: 303,
        uidValidity: UID_VALIDITY,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
      },
      {
        subject: "S4 unsynced row",
        from: "jan@example.com",
        to: ALICE_IMAP,
        date: new Date("2026-12-17T09:00:00.000Z"),
        text: "No validity here.",
        messageId: "<s4-nov@fake.local>",
        messageUid: 304,
        uidValidity: null,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
      },
      {
        subject: "S4 bob private",
        from: "bob@example.com",
        to: BOB_IMAP,
        date: new Date("2026-12-22T09:00:00.000Z"),
        text: "Bob only.",
        messageId: "<s4-bob@fake.local>",
        messageUid: 401,
        uidValidity: UID_VALIDITY,
        mailbox: "INBOX",
        clientUser: BOB_IMAP,
      },
    ])
    .returning({ id: email_messages.id, subject: email_messages.subject });
  for (const row of inserted) {
    messageIds.push(row.id);
    if (row.subject === "S4 move target one") m.inbox1 = row.id;
    else if (row.subject === "S4 restore source") m.trash1 = row.id;
    else if (row.subject === "S4 db-side sent row") m.sentNoUid = row.id;
    else if (row.subject === "S4 linked message") m.linked = row.id;
    else if (row.subject === "S4 unsynced row") m.inboxNoValidity = row.id;
    else m.bobInbox = row.id;
  }
  if (
    m.inbox1 === 0 ||
    m.trash1 === 0 ||
    m.sentNoUid === 0 ||
    m.linked === 0 ||
    m.inboxNoValidity === 0 ||
    m.bobInbox === 0
  )
    throw new Error("S4 seed: message insert failed");

  await db.insert(email_messages_to_files).values([
    { emailMessageId: m.linked, fileId },
  ]);
  await db
    .insert(orders_to_email_messages)
    .values([{ orderId, emailMessageId: m.linked }]);

  // The spy stands in for the registered IMAP implementation (the real
  // one is wired at the root router; here the seam itself is the proof
  // target).
  registerEmailMessageServerOps(recordingSpy());
});

afterAll(async () => {
  registerEmailMessageServerOps(null);
  if (!hasDatabase) return;
  const db = getDb();
  // Joins first (FK order), then the rows they reference.
  if (messageIds.length > 0) {
    await db
      .delete(orders_to_email_messages)
      .where(inArray(orders_to_email_messages.emailMessageId, messageIds));
    await db
      .delete(email_messages_to_files)
      .where(inArray(email_messages_to_files.emailMessageId, messageIds));
    await db.delete(email_messages).where(inArray(email_messages.id, messageIds));
  }
  if (fileId > 0) await db.delete(files).where(eq(files.id, fileId));
  if (orderId > 0) await db.delete(orders).where(eq(orders.id, orderId));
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

describe.skipIf(!hasDatabase)("emailMessageRouter S4 folder lifecycle", () => {
  const aliceCaller = () => caller(alice);

  async function row(id: number) {
    const db = getDb();
    const [found] = await db
      .select()
      .from(email_messages)
      .where(and(inArray(email_messages.id, [id])));
    return found;
  }

  async function joinCounts(messageId: number) {
    const db = getDb();
    const fileJoinRows = await db
      .select()
      .from(email_messages_to_files)
      .where(eq(email_messages_to_files.emailMessageId, messageId));
    const orderJoinRows = await db
      .select()
      .from(orders_to_email_messages)
      .where(eq(orders_to_email_messages.emailMessageId, messageId));
    return { fileJoins: fileJoinRows.length, orderJoins: orderJoinRows.length };
  }

  it("moveMessage updates the folder and reports the SOURCE mailbox to the seam", async () => {
    spyCalls = [];
    const updated = await aliceCaller().moveMessage({
      id: m.inbox1,
      mailbox: "Archive",
    });
    expect(updated.mailbox).toBe("Archive");
    expect((await row(m.inbox1))?.mailbox).toBe("Archive");
    expect(spyCalls).toEqual([
      {
        op: "moveMessages",
        targets: [
          {
            clientUser: ALICE_IMAP,
            mailbox: "INBOX", // the SOURCE folder (pre-update row)
            uid: 301,
            uidValidity: UID_VALIDITY,
          },
        ],
        payload: "Archive",
      },
    ]);
  });

  it("moveMessage to the same folder is a DB-side no-op (no seam call)", async () => {
    spyCalls = [];
    const updated = await aliceCaller().moveMessage({
      id: m.inbox1,
      mailbox: "Archive",
    });
    expect(updated.mailbox).toBe("Archive");
    expect(spyCalls).toEqual([]);
  });

  it("moveMessage accepts an arbitrary IMAP folder path", async () => {
    spyCalls = [];
    const updated = await aliceCaller().moveMessage({
      id: m.inbox1,
      mailbox: "Projects/2026",
    });
    expect(updated.mailbox).toBe("Projects/2026");
    expect((await row(m.inbox1))?.mailbox).toBe("Projects/2026");
    // The destination passes through untouched — special-use
    // provisioning is the delegate's job, not the seam's.
    expect(spyCalls).toEqual([
      {
        op: "moveMessages",
        targets: [
          {
            clientUser: ALICE_IMAP,
            mailbox: "Archive",
            uid: 301,
            uidValidity: UID_VALIDITY,
          },
        ],
        payload: "Projects/2026",
      },
    ]);
  });

  it("unsynced rows (no stored validity) move DB-only (no seam call)", async () => {
    spyCalls = [];
    const updated = await aliceCaller().moveMessage({
      id: m.inboxNoValidity,
      mailbox: "Archive",
    });
    expect(updated.mailbox).toBe("Archive");
    expect(spyCalls).toEqual([]);
  });

  it("restore moves a message back to INBOX (source Trash)", async () => {
    spyCalls = [];
    const updated = await aliceCaller().restore({ id: m.trash1 });
    expect(updated.mailbox).toBe("INBOX");
    expect((await row(m.trash1))?.mailbox).toBe("INBOX");
    expect(spyCalls).toEqual([
      {
        op: "moveMessages",
        targets: [
          {
            clientUser: ALICE_IMAP,
            mailbox: "Trash",
            uid: 302,
            uidValidity: UID_VALIDITY,
          },
        ],
        payload: "INBOX",
      },
    ]);
  });

  it("permanentDelete purges rows + joins in FK order and reports the count", async () => {
    spyCalls = [];
    const result = await aliceCaller().permanentDelete({
      ids: [m.sentNoUid, m.linked, m.inboxNoValidity, m.bobInbox, 2_000_000_000],
    });
    // alice's three rows deleted; bob's row and the unknown id are
    // silently excluded (existence hiding — partial batch).
    expect(result).toEqual({ deleted: 3 });
    expect(await row(m.sentNoUid)).toBeUndefined();
    expect(await row(m.linked)).toBeUndefined();
    expect(await row(m.inboxNoValidity)).toBeUndefined();
    // bob's row survives untouched.
    expect((await row(m.bobInbox))?.mailbox).toBe("INBOX");
    // The linked message's join rows are gone...
    const joins = await joinCounts(m.linked);
    expect(joins.fileJoins).toBe(0);
    expect(joins.orderJoins).toBe(0);
    // ...while the referenced files/orders rows are KEPT (the purge
    // removes join rows only — plan §3.2, legacy deleteById parity).
    const db = getDb();
    const [fileRow] = await db.select().from(files).where(eq(files.id, fileId));
    const [orderRow] = await db.select().from(orders).where(eq(orders.id, orderId));
    expect(fileRow).toBeDefined();
    expect(orderRow).toBeDefined();
    // Seam targets: only the uid-bearing + validity-bearing row (the
    // Sent row has no uid; the unsynced row has no validity).
    expect(spyCalls).toEqual([
      {
        op: "deleteMessages",
        targets: [
          {
            clientUser: ALICE_IMAP,
            mailbox: "INBOX",
            uid: 303,
            uidValidity: UID_VALIDITY,
          },
        ],
        payload: undefined,
      },
    ]);
  });

  it("hides foreign/unknown ids behind NOT_FOUND (all three lifecycle ops)", async () => {
    // bob cannot touch alice's rows...
    await expect(
      caller(bob).moveMessage({ id: m.inbox1, mailbox: "Trash" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // ...erin has NO credential at all...
    await expect(caller(erin).restore({ id: m.inbox1 })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      caller(erin).permanentDelete({ ids: [m.inbox1] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // ...alice cannot touch bob's...
    await expect(
      aliceCaller().permanentDelete({ ids: [m.bobInbox] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // ...and unknown ids 404 the same way.
    await expect(
      aliceCaller().moveMessage({ id: 2_000_000_000, mailbox: "Trash" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      aliceCaller().restore({ id: 2_000_000_000 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Nothing changed.
    expect((await row(m.inbox1))?.mailbox).toBe("Projects/2026");
    expect((await row(m.bobInbox))?.mailbox).toBe("INBOX");
  });

  it("denies non-employees (the employeeProcedure gate)", async () => {
    await expect(
      caller(carol, "normal").moveMessage({ id: m.inbox1, mailbox: "Trash" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(carol, "normal").restore({ id: m.inbox1 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(carol, "normal").permanentDelete({ ids: [m.inbox1] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("throwing delegates never fail the lifecycle mutations (best-effort contract)", async () => {
    registerEmailMessageServerOps({
      async moveMessages() {
        throw new Error("imap server unreachable");
      },
      async deleteMessages() {
        throw new Error("imap server unreachable");
      },
    });
    try {
      // The DB mutation commits despite the server failure...
      const moved = await aliceCaller().moveMessage({
        id: m.inbox1,
        mailbox: "Trash",
      });
      expect(moved.mailbox).toBe("Trash");
      expect((await row(m.inbox1))?.mailbox).toBe("Trash");
      // ...and a throwing delete delegate behaves the same.
      const purged = await aliceCaller().permanentDelete({
        ids: [m.inbox1],
      });
      expect(purged).toEqual({ deleted: 1 });
      expect(await row(m.inbox1)).toBeUndefined();
    } finally {
      // Restore the recording spy for any later run.
      registerEmailMessageServerOps(recordingSpy());
    }
  });
});
