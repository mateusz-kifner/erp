// Integration tests for the step 6.4 S2 inbox read API against a REAL
// Postgres: DB-backed list (filters + keyset pagination + snippet/
// hasAttachment), getMessage (full bodies + attachments, existence-
// hiding authz), folderCounts and search — plus the credential-
// assignment scoping rule and the employeeProcedure gate.
//
// GATED (plan §7 DB-skip convention, features/email imap.test.ts
// precedent): every test skips unless DATABASE_URL points at a
// MIGRATED throwaway database, so the offline battery (`pnpm test`
// from the repo root) never touches a database. Driver used for the
// stage proof (recorded in the S2 commit + stage report):
//
//   docker run -d --name email-s2-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55440:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s2-proof psql -U postgres -c 'CREATE DATABASE email_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55440/email_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55440/email_test \
//     pnpm --filter @bluevoid/email-message test
//
// Fixtures are RUN-namespaced (like the chat integration tests) so
// repeated runs against one database never collide; afterAll removes
// every row the file created. Tests run sequentially and share the
// seeded credential/messages.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { getDb } from "@bluevoid/db";
import {
  email_credentials,
  email_credentials_to_users,
  email_messages,
  email_messages_to_files,
  files,
  users,
} from "@bluevoid/db";

import { emailMessageRouter } from "./router";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s2-alice-${RUN}`; // employee WITH a credential
const bob = `s2-bob-${RUN}`; // employee, a DIFFERENT credential
const carol = `s2-carol-${RUN}`; // normal role — role-gate denial
const erin = `s2-erin-${RUN}`; // employee WITHOUT any credential
const ALICE_IMAP = `s2-alice-imap-${RUN}@example.invalid`;
const BOB_IMAP = `s2-bob-imap-${RUN}@example.invalid`;

type Caller = ReturnType<typeof emailMessageRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailMessageRouter.createCaller({ session: { user: { id: userId, role } } });

// ids for cleanup
let aliceCredentialId = 0;
let bobCredentialId = 0;
let attachmentFileId = 0;

// message ids captured by the seeding for assertions/cleanup
const aliceMessageIds: number[] = [];
let bobMessageId = 0;
let m1Id = 0; // "Order confirmation" — the attachment-bearing message

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "S2 Alice", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "S2 Bob", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "S2 Carol", email: `${carol}@example.com`, role: "normal" },
    { id: erin, name: "S2 Erin", email: `${erin}@example.com`, role: "employee" },
  ]);

  const [aliceCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_IMAP,
      protocol: "imap",
      password: "s2-secret",
    })
    .returning();
  const [bobCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: BOB_IMAP,
      protocol: "imap",
      password: "s2-secret-2",
    })
    .returning();
  if (!aliceCred || !bobCred) throw new Error("S2 seed: credentials insert failed");
  aliceCredentialId = aliceCred.id;
  bobCredentialId = bobCred.id;
  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    { emailCredentialsId: bobCredentialId, userId: bob },
  ]);

  // One attachment for the hasAttachment/getMessage proofs.
  const [file] = await db
    .insert(files)
    .values({
      size: 3,
      filepath: `s2-test-${RUN}.png`,
      originalFilename: "pixel.png",
      filename: `pixel_${RUN}.png`,
      newFilename: `s2-${RUN}`,
      mimetype: "image/png",
      hash: "s2hash00",
      token: "s2token",
    })
    .returning();
  if (!file) throw new Error("S2 seed: files insert failed");
  attachmentFileId = file.id;

  const inserted = await db
    .insert(email_messages)
    .values([
      {
        subject: "Order confirmation",
        from: "Jan Kowalski <jan@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-20T09:00:00.000Z"),
        html: "<p>Treść HTML porządkowania.</p>",
        text: "Treść wiadomości testowej — potwierdzenie zamówienia.",
        messageId: "<order-confirmation@fake.local>",
        messageUid: 1,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: false,
        starred: true,
        threadKey: "<order-confirmation@fake.local>",
      },
      {
        subject: "Re: Order confirmation",
        from: "BlueVoid Admin <admin@bluevoid.local>",
        to: ALICE_IMAP,
        date: new Date("2026-12-21T10:00:00.000Z"),
        html: "<p>Reply body.</p>",
        text: "Reply text.",
        messageId: "<reply-1@fake.local>",
        messageUid: 2,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: true,
        threadKey: "<order-confirmation@fake.local>",
      },
      {
        // NULL date edge: must sort LAST (DESC NULLS LAST) and round-
        // trip through the null-date keyset cursor.
        subject: "Undated message",
        from: "Anna Nowak <anna@example.com>",
        to: ALICE_IMAP,
        date: null,
        text: "No date here.",
        messageId: "<undated@fake.local>",
        messageUid: 3,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: false,
      },
      {
        subject: "Sent copy",
        from: ALICE_IMAP,
        to: "jan@example.com",
        date: new Date("2026-12-19T08:00:00.000Z"),
        text: "Sent copy text.",
        messageId: "<sent-1@fake.local>",
        messageUid: null, // DB-side Sent rows carry no uid (plan §3.2)
        mailbox: "Sent",
        clientUser: ALICE_IMAP,
        seen: false,
      },
      {
        // Bob's message: the scoping denial proofs.
        subject: "Bob private thread",
        from: "bob@example.com",
        to: BOB_IMAP,
        date: new Date("2026-12-22T12:00:00.000Z"),
        text: "Bob only.",
        messageId: "<bob-1@fake.local>",
        messageUid: 1,
        mailbox: "INBOX",
        clientUser: BOB_IMAP,
        seen: false,
      },
    ])
    .returning({
      id: email_messages.id,
      clientUser: email_messages.clientUser,
      subject: email_messages.subject,
    });
  for (const row of inserted) {
    if (row.clientUser === ALICE_IMAP) aliceMessageIds.push(row.id);
    else bobMessageId = row.id;
    if (row.subject === "Order confirmation") m1Id = row.id;
  }
  if (m1Id === 0 || bobMessageId === 0)
    throw new Error("S2 seed: message insert failed");
  await db
    .insert(email_messages_to_files)
    .values({ emailMessageId: m1Id, fileId: attachmentFileId });
});

afterAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  // Join rows first (FKs are NO ACTION), then files, messages,
  // credential assignments, credentials, users.
  if (aliceMessageIds.length > 0) {
    await db
      .delete(email_messages_to_files)
      .where(inArray(email_messages_to_files.emailMessageId, aliceMessageIds));
  }
  if (attachmentFileId !== 0) {
    await db.delete(files).where(eq(files.id, attachmentFileId));
  }
  const messageUserIds = [ALICE_IMAP, BOB_IMAP];
  await db
    .delete(email_messages)
    .where(inArray(email_messages.clientUser, messageUserIds));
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
    .where(
      inArray(email_credentials.id, [aliceCredentialId, bobCredentialId]),
    );
  await db.delete(users).where(inArray(users.id, [alice, bob, carol, erin]));
});

describe.skipIf(!hasDatabase)("emailMessageRouter S2 read API", () => {
  const aliceCaller = () => caller(alice);

  it("list returns the folder newest-first (NULL dates last) with snippet + hasAttachment", async () => {
    const page = await aliceCaller().list({});
    expect(page.hasMore).toBe(false);
    // m2 (12-21) > m1 (12-20) > m3 (NULL, last); Sent not included.
    expect(page.messages.map((m) => m.subject)).toEqual([
      "Re: Order confirmation",
      "Order confirmation",
      "Undated message",
    ]);
    expect(page.messages.every((m) => m.mailbox === "INBOX")).toBe(true);
    // No full bodies in the list payload (plan §3.1: derived snippet).
    expect(page.messages[0]).not.toHaveProperty("html");
    expect(page.messages[0]).not.toHaveProperty("text");
    const order = page.messages.find(
      (m) => m.subject === "Order confirmation",
    );
    expect(order?.snippet).toContain("potwierdzenie zamówienia");
    expect(order?.hasAttachment).toBe(true);
    expect(order?.threadKey).toBe("<order-confirmation@fake.local>");
    const undated = page.messages.find(
      (m) => m.subject === "Undated message",
    );
    expect(undated?.snippet).toBe("No date here.");
    expect(undated?.hasAttachment).toBe(false);
  });

  it("list paginates by keyset cursor and reports hasMore", async () => {
    const first = await aliceCaller().list({ limit: 2 });
    expect(first.messages).toHaveLength(2);
    expect(first.hasMore).toBe(true);
    const last = first.messages[first.messages.length - 1];
    expect(last).toBeDefined();
    const second = await aliceCaller().list({
      limit: 2,
      cursor: { date: last?.date ?? null, id: last?.id ?? 0 },
    });
    expect(second.messages).toHaveLength(1);
    expect(second.messages[0]?.subject).toBe("Undated message");
    expect(second.hasMore).toBe(false);
    // The null-date cursor (the last row of page two) exhausts the set.
    const third = await aliceCaller().list({
      limit: 2,
      cursor: { date: null, id: second.messages[0]?.id ?? 0 },
    });
    expect(third.messages).toHaveLength(0);
    expect(third.hasMore).toBe(false);
  });

  it("list filters by seen / starred / query (case-insensitive)", async () => {
    const unread = await aliceCaller().list({ seen: false });
    expect(unread.messages.map((m) => m.subject).sort()).toEqual([
      "Order confirmation",
      "Undated message",
    ]);
    const starred = await aliceCaller().list({ starred: true });
    expect(starred.messages.map((m) => m.subject)).toEqual([
      "Order confirmation",
    ]);
    const query = await aliceCaller().list({ query: "ORDER" });
    expect(query.messages.map((m) => m.subject).sort()).toEqual([
      "Order confirmation",
      "Re: Order confirmation",
    ]);
    // A folder filter other than the default.
    const sent = await aliceCaller().list({ mailbox: "Sent" });
    expect(sent.messages.map((m) => m.subject)).toEqual(["Sent copy"]);
  });

  it("scopes every message to the caller's assigned credentials", async () => {
    const bobPage = await caller(bob).list({});
    expect(bobPage.messages.map((m) => m.subject)).toEqual([
      "Bob private thread",
    ]);
    // Erin has NO credential — empty pages without querying.
    const erinPage = await caller(erin).list({});
    expect(erinPage).toEqual({ messages: [], hasMore: false });
    const erinCounts = await caller(erin).folderCounts();
    expect(erinCounts).toEqual([]);
  });

  it("getMessage returns full bodies + attachments, and hides foreign/unknown ids", async () => {
    const message = await aliceCaller().getMessage({
      id: m1Id,
    });
    expect(message.html).toBe("<p>Treść HTML porządkowania.</p>");
    expect(message.text).toContain("potwierdzenie zamówienia");
    expect(message.attachments).toHaveLength(1);
    expect(message.attachments[0]).toMatchObject({
      originalFilename: "pixel.png",
      mimetype: "image/png",
    });
    // Existence-hiding authz: bob and erin cannot see alice's message,
    // alice cannot see bob's, and unknown ids 404 the same way.
    await expect(
      caller(bob).getMessage({ id: m1Id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(erin).getMessage({ id: m1Id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      aliceCaller().getMessage({ id: bobMessageId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      aliceCaller().getMessage({ id: 2_000_000_000 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("folderCounts reports per-folder totals and unread counts", async () => {
    const counts = await aliceCaller().folderCounts();
    const byMailbox = new Map(counts.map((c) => [c.mailbox, c]));
    expect(byMailbox.get("INBOX")).toMatchObject({
      total: 3,
      unread: 2,
    });
    expect(byMailbox.get("Sent")).toMatchObject({ total: 1, unread: 1 });
  });

  it("search requires a query and spans folders when the mailbox is unset", async () => {
    await expect(aliceCaller().search({} as never)).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const found = await aliceCaller().search({ query: "confirmation" });
    // INBOX has both confirmation rows; the Sent row does not match.
    expect(found.messages.map((m) => m.subject).sort()).toEqual([
      "Order confirmation",
      "Re: Order confirmation",
    ]);
    const folderScoped = await aliceCaller().search({
      query: "copy",
      mailbox: "Sent",
    });
    expect(folderScoped.messages.map((m) => m.subject)).toEqual([
      "Sent copy",
    ]);
    const bobSearch = await caller(bob).search({ query: "bob" });
    expect(bobSearch.messages.map((m) => m.subject)).toEqual([
      "Bob private thread",
    ]);
  });

  it("denies non-employees (the employeeProcedure gate)", async () => {
    await expect(
      caller(carol, "normal").list({}),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(carol, "normal").folderCounts(),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});