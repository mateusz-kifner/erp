// Integration tests for the step 6.4 S5 threading read API against a
// REAL Postgres: `thread(key)` (sibling query — conversation order,
// cross-folder members, existence-hiding scoping) and `listThreads`
// (thread-grouped list — latest + count + unread per conversation,
// filter-then-group semantics, keyless singleton groups, keyset
// pagination over GROUP positions, credential scoping, role gate).
//
// GATED (plan §7 DB-skip convention, features/email imap.test.ts
// precedent): every test skips unless DATABASE_URL points at a
// MIGRATED throwaway database, so the offline battery (`pnpm test`
// from the repo root) never touches a database. Driver used for the
// stage proof (recorded in the S5 commit + stage report):
//
//   docker run -d --name email-s5-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55444:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s5-proof psql -U postgres -c 'CREATE DATABASE email_s5_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55444/email_s5_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55444/email_s5_test pnpm db:seed
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55444/email_s5_test \
//     pnpm --filter @bluevoid/email-message test
//
// Fixtures are RUN-namespaced (like the S2/S3/S4 suites) so repeated
// runs against one database never collide; afterAll removes every row
// the file created. Tests run sequentially and share the seeded
// credential/messages. The fixture mirrors the S1b seed story: one
// 4-message thread spanning INBOX + Sent (root -> clarification ->
// quote-PDF Sent reply -> acceptance), plus the edge shapes the grouping
// query must survive — a keyless row (no Message-ID, no subject), an
// undated row (NULLS LAST) and a second thread in another folder.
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
const alice = `s5-alice-${RUN}`; // employee WITH a credential
const bob = `s5-bob-${RUN}`; // employee, a DIFFERENT credential
const carol = `s5-carol-${RUN}`; // normal role — role-gate denial
const erin = `s5-erin-${RUN}`; // employee WITHOUT any credential
const ALICE_IMAP = `s5-alice-imap-${RUN}@example.invalid`;
const BOB_IMAP = `s5-bob-imap-${RUN}@example.invalid`;

// The fixture thread's key — every wycena member derives it (S2 chain).
const THREAD_KEY = "<s5-thread-root@fake.local>";
const SOLO_KEY = "<s5-solo@fake.local>";
const OTHER_KEY = "<s5-other@fake.local>";
const UNDATED_KEY = "<s5-undated@fake.local>";
const BOB_KEY = "<s5-bob@fake.local>";

const UID_VALIDITY = 1_767_225_600; // the seed's constant, for coherence

type Caller = ReturnType<typeof emailMessageRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailMessageRouter.createCaller({ session: { user: { id: userId, role } } });

// ids for assertions/cleanup
let aliceCredentialId = 0;
let bobCredentialId = 0;
let attachmentFileId = 0;

const aliceMessageIds: number[] = [];
let bobMessageId = 0;
// wycena thread members (conversation order)
let m1Id = 0; // root, INBOX, unread
let m2Id = 0; // clarification, INBOX, unread
let m3Id = 0; // our reply, Sent, read, quote-PDF attachment
let m4Id = 0; // acceptance, INBOX, read + starred
// edge rows
let m5Id = 0; // solo thread, INBOX
let m6Id = 0; // KEYLESS row (no messageId, no subject) — singleton group
let m8Id = 0; // other thread root, Archive
let m9Id = 0; // other thread reply, Archive, unread
let m10Id = 0; // UNDATED row — NULLS LAST group position

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "S5 Alice", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "S5 Bob", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "S5 Carol", email: `${carol}@example.com`, role: "normal" },
    { id: erin, name: "S5 Erin", email: `${erin}@example.com`, role: "employee" },
  ]);

  const [aliceCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_IMAP,
      protocol: "imap",
      password: "s5-secret",
    })
    .returning();
  const [bobCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: BOB_IMAP,
      protocol: "imap",
      password: "s5-secret-2",
    })
    .returning();
  if (!aliceCred || !bobCred) throw new Error("S5 seed: credentials insert failed");
  aliceCredentialId = aliceCred.id;
  bobCredentialId = bobCred.id;
  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    { emailCredentialsId: bobCredentialId, userId: bob },
  ]);

  // The quote-PDF attachment on the Sent thread reply (the S1b seed's
  // S8 sent-attachment shape) — proves hasAttachment on a thread member.
  const [file] = await db
    .insert(files)
    .values({
      size: 3,
      filepath: `s5-test-${RUN}.pdf`,
      originalFilename: "wycena.pdf",
      filename: `wycena_${RUN}.pdf`,
      newFilename: `s5-${RUN}`,
      mimetype: "application/pdf",
      hash: "s5hash00",
      token: "s5token",
    })
    .returning();
  if (!file) throw new Error("S5 seed: files insert failed");
  attachmentFileId = file.id;

  const inserted = await db
    .insert(email_messages)
    .values([
      {
        // ── The 4-message thread (mirrors the S1b seed story) ──
        subject: "S5 kampania — wycena bluz",
        from: "Jan Kowalski <jan@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-20T09:00:00.000Z"),
        html: "<p>Prośba o wycenę.</p>",
        text: "Prośba o wycenę 200 bluz z logo.",
        messageId: "<s5-thread-root@fake.local>",
        messageUid: 9101,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: false,
        starred: false,
        uidValidity: UID_VALIDITY,
        threadKey: THREAD_KEY, // derived: no references => own Message-ID
      },
      {
        subject: "Re: S5 kampania — wycena bluz",
        from: "Jan Kowalski <jan@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-21T10:00:00.000Z"),
        html: "<p>Doprecyzowanie.</p>",
        text: "Doprecyzowanie do zapytania — rozkłady rozmiarów.",
        messageId: "<s5-thread-reply@fake.local>",
        messageUid: 9102,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        inReplyTo: "<s5-thread-root@fake.local>",
        messageReferences: "<s5-thread-root@fake.local>",
        seen: false,
        starred: false,
        uidValidity: UID_VALIDITY,
        threadKey: THREAD_KEY, // derived: first reference
      },
      {
        subject: "Re: S5 kampania — wycena bluz",
        from: `Biuro <${ALICE_IMAP}>`,
        to: "Jan Kowalski <jan@example.com>",
        date: new Date("2026-12-22T11:00:00.000Z"),
        html: "<p>Wycena w załączniku.</p>",
        text: "W załączniku przesyłamy wycenę.",
        messageId: "<s5-thread-sent@fake.local>",
        messageUid: null, // DB-side Sent rows carry no uid (plan §3.2)
        mailbox: "Sent",
        clientUser: ALICE_IMAP,
        inReplyTo: "<s5-thread-reply@fake.local>",
        messageReferences:
          "<s5-thread-root@fake.local> <s5-thread-reply@fake.local>",
        seen: true,
        starred: false,
        threadKey: THREAD_KEY,
      },
      {
        subject: "Re: S5 kampania — wycena bluz",
        from: "Jan Kowalski <jan@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-23T12:00:00.000Z"),
        html: "<p>Akceptacja.</p>",
        text: "Akceptujemy wycenę — proszę o start produkcji.",
        messageId: "<s5-thread-accept@fake.local>",
        messageUid: 9103,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        inReplyTo: "<s5-thread-sent@fake.local>",
        messageReferences:
          "<s5-thread-root@fake.local> <s5-thread-reply@fake.local> <s5-thread-sent@fake.local>",
        seen: true,
        starred: true, // the accepted deal — starred demo row
        uidValidity: UID_VALIDITY,
        threadKey: THREAD_KEY,
      },
      {
        // ── Edge rows ──
        subject: "S5 solo temat",
        from: "Anna Nowak <anna@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-24T09:00:00.000Z"),
        text: "Solo thread, single member.",
        messageId: "<s5-solo@fake.local>",
        messageUid: 9104,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: false,
        uidValidity: UID_VALIDITY,
        threadKey: SOLO_KEY,
      },
      {
        // KEYLESS: no messageId, no subject => thread_key NULL. Must form
        // its OWN singleton group, never lump with other keyless rows.
        subject: null,
        from: "bounce@example.com",
        to: ALICE_IMAP,
        date: new Date("2026-12-25T09:00:00.000Z"),
        text: "Keyless bounce.",
        messageId: null,
        messageUid: 9105,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: false,
        uidValidity: UID_VALIDITY,
        threadKey: null,
      },
      {
        subject: "S5 other thread root",
        from: "Other <other@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-18T09:00:00.000Z"),
        text: "Other thread root.",
        messageId: "<s5-other-root@fake.local>",
        messageUid: 9106,
        mailbox: "Archive",
        clientUser: ALICE_IMAP,
        seen: true,
        uidValidity: UID_VALIDITY,
        threadKey: OTHER_KEY,
      },
      {
        subject: "Re: S5 other thread root",
        from: "Other <other@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-19T10:00:00.000Z"),
        text: "Other thread reply.",
        messageId: "<s5-other-reply@fake.local>",
        messageUid: 9107,
        mailbox: "Archive",
        clientUser: ALICE_IMAP,
        inReplyTo: "<s5-other-root@fake.local>",
        messageReferences: "<s5-other-root@fake.local>",
        seen: false,
        uidValidity: UID_VALIDITY,
        threadKey: OTHER_KEY,
      },
      {
        // UNDATED: date NULL => the group sorts LAST (NULLS LAST), the
        // same convention the flat list uses.
        subject: "S5 undated temat",
        from: "Anna Nowak <anna@example.com>",
        to: ALICE_IMAP,
        date: null,
        text: "Undated message.",
        messageId: "<s5-undated@fake.local>",
        messageUid: 9108,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        seen: false,
        uidValidity: UID_VALIDITY,
        threadKey: UNDATED_KEY,
      },
      {
        // Bob's own thread: the scoping denials + his own happy path.
        subject: "Bob private thread",
        from: "bob@example.com",
        to: BOB_IMAP,
        date: new Date("2026-12-22T08:00:00.000Z"),
        text: "Bob only.",
        messageId: "<s5-bob@fake.local>",
        messageUid: 1,
        mailbox: "INBOX",
        clientUser: BOB_IMAP,
        seen: false,
        threadKey: BOB_KEY,
      },
    ])
    .returning({
      id: email_messages.id,
      clientUser: email_messages.clientUser,
      messageUid: email_messages.messageUid,
      mailbox: email_messages.mailbox,
    });
  for (const row of inserted) {
    if (row.clientUser === BOB_IMAP) {
      bobMessageId = row.id;
      continue;
    }
    aliceMessageIds.push(row.id);
    // Identify by uid — deterministic, independent of RETURNING order.
    switch (row.messageUid) {
      case 9101: m1Id = row.id; break;
      case 9102: m2Id = row.id; break;
      case 9103: m4Id = row.id; break;
      case 9104: m5Id = row.id; break;
      case 9105: m6Id = row.id; break; // keyless row
      case 9106: m8Id = row.id; break;
      case 9107: m9Id = row.id; break;
      case 9108: m10Id = row.id; break;
      default:
        if (row.mailbox === "Sent") m3Id = row.id; // the uid-less Sent reply
    }
  }
  if (
    !m1Id || !m2Id || !m3Id || !m4Id || !m5Id || !m6Id ||
    !m8Id || !m9Id || !m10Id || !bobMessageId
  )
    throw new Error("S5 seed: message insert failed");
  await db
    .insert(email_messages_to_files)
    .values({ emailMessageId: m3Id, fileId: attachmentFileId });
});

afterAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  // Join rows first (FKs are NO ACTION), then files, messages,
  // credential assignments, credentials, users (the S2 order).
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

describe.skipIf(!hasDatabase)("emailMessageRouter S5 threading", () => {
  const aliceCaller = () => caller(alice);

  it("thread(key) returns every member in conversation order, across folders", async () => {
    const members = await aliceCaller().thread({ key: THREAD_KEY });
    // Conversation order (date ASC): root -> clarification -> Sent reply
    // -> acceptance. The Sent member interleaves — threads span folders.
    expect(members.map((m) => m.id)).toEqual([m1Id, m2Id, m3Id, m4Id]);
    expect(members.map((m) => m.mailbox)).toEqual([
      "INBOX",
      "INBOX",
      "Sent",
      "INBOX",
    ]);
    expect(members.every((m) => m.threadKey === THREAD_KEY)).toBe(true);
    // List-item shape: derived snippet + hasAttachment, NO full bodies
    // (S2's payload discipline — the UI expands via getMessage).
    expect(members[0]).not.toHaveProperty("html");
    expect(members[0]).not.toHaveProperty("text");
    expect(members[0]?.snippet).toContain("Prośba o wycenę");
    expect(members[2]?.hasAttachment).toBe(true); // the quote-PDF Sent reply
    expect(members[0]?.hasAttachment).toBe(false);
    expect(members[0]?.messageUid).toBe(9101);
    expect(members[2]?.messageUid).toBeNull(); // DB-side Sent row
  });

  it("thread(key) hides existence: foreign/unknown keys and credential-less callers", async () => {
    // Bob cannot see alice's thread (existence hiding — the S2 rule).
    await expect(
      caller(bob).thread({ key: THREAD_KEY }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Erin has no credential at all.
    await expect(
      caller(erin).thread({ key: THREAD_KEY }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Unknown key and alice-reaching-for-bob's key: same NOT_FOUND.
    await expect(
      aliceCaller().thread({ key: "<nope@fake.local>" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      aliceCaller().thread({ key: BOB_KEY }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Bob's own thread works for bob (the scoped happy path).
    const bobMembers = await caller(bob).thread({ key: BOB_KEY });
    expect(bobMembers.map((m) => m.id)).toEqual([bobMessageId]);
    // Boundary: the empty key never groups (threading.ts) — BAD_REQUEST.
    await expect(
      aliceCaller().thread({ key: "" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("listThreads groups INBOX threads: latest + count + unread, keyless singleton last-in-time first", async () => {
    const page = await aliceCaller().listThreads({});
    expect(page.hasMore).toBe(false);
    // Group order = latest member DESC (NULLS LAST):
    // keyless singleton (12-25) > solo (12-24) > wycena (12-23) > undated (NULL).
    expect(page.threads.map((t) => t.threadKey)).toEqual([
      null,
      SOLO_KEY,
      THREAD_KEY,
      UNDATED_KEY,
    ]);
    const wycena = page.threads[2];
    // INBOX members only (m3 is Sent): count 3, unread 2 (root +
    // clarification), latest = the acceptance (read + starred).
    expect(wycena?.messageCount).toBe(3);
    expect(wycena?.unreadCount).toBe(2);
    expect(wycena?.latest.id).toBe(m4Id);
    expect(wycena?.latest.starred).toBe(true);
    expect(wycena?.latest.seen).toBe(true);
    const keyless = page.threads[0];
    // The keyless row forms its OWN singleton group (never lumped).
    expect(keyless?.messageCount).toBe(1);
    expect(keyless?.unreadCount).toBe(1);
    expect(keyless?.latest.id).toBe(m6Id);
    // The undated group sorts LAST (NULLS LAST).
    const undated = page.threads[3];
    expect(undated?.latest.date).toBeNull();
    expect(undated?.messageCount).toBe(1);
  });

  it("listThreads applies filters to MEMBERS, then groups the remainder", async () => {
    // seen=false: wycena keeps only its unread INBOX members (m1, m2) —
    // count 2, latest the clarification.
    const unread = await aliceCaller().listThreads({ seen: false });
    const unreadWycena = unread.threads.find((t) => t.threadKey === THREAD_KEY);
    expect(unreadWycena?.messageCount).toBe(2);
    expect(unreadWycena?.unreadCount).toBe(2);
    expect(unreadWycena?.latest.id).toBe(m2Id);
    // mailbox=Sent: wycena appears with its single Sent member (the
    // quote-PDF reply) — the cross-folder thread seen from one folder.
    const sent = await aliceCaller().listThreads({ mailbox: "Sent" });
    expect(sent.threads).toHaveLength(1);
    expect(sent.threads[0]?.threadKey).toBe(THREAD_KEY);
    expect(sent.threads[0]?.messageCount).toBe(1);
    expect(sent.threads[0]?.unreadCount).toBe(0);
    expect(sent.threads[0]?.latest.id).toBe(m3Id);
    expect(sent.threads[0]?.latest.hasAttachment).toBe(true);
    // mailbox=Archive: only the other thread (m8, m9) — count 2, unread 1.
    const archive = await aliceCaller().listThreads({ mailbox: "Archive" });
    expect(archive.threads).toHaveLength(1);
    expect(archive.threads[0]).toMatchObject({
      threadKey: OTHER_KEY,
      messageCount: 2,
      unreadCount: 1,
    });
    expect(archive.threads[0]?.latest.id).toBe(m9Id);
    // query narrows to the matching member(s): only m2 carries
    // "doprecyzowanie" => wycena group with count 1.
    const narrowed = await aliceCaller().listThreads({ query: "doprecyzowanie" });
    expect(narrowed.threads).toHaveLength(1);
    expect(narrowed.threads[0]).toMatchObject({
      threadKey: THREAD_KEY,
      messageCount: 1,
    });
    expect(narrowed.threads[0]?.latest.id).toBe(m2Id);
    // starred=true: only the acceptance member survives.
    const starred = await aliceCaller().listThreads({ starred: true });
    expect(starred.threads).toHaveLength(1);
    expect(starred.threads[0]).toMatchObject({
      threadKey: THREAD_KEY,
      messageCount: 1,
    });
    expect(starred.threads[0]?.latest.id).toBe(m4Id);
  });

  it("listThreads paginates by keyset cursor over GROUP positions (NULLS LAST last)", async () => {
    const first = await aliceCaller().listThreads({ limit: 2 });
    expect(first.threads).toHaveLength(2);
    expect(first.hasMore).toBe(true);
    const last = first.threads[first.threads.length - 1];
    expect(last?.threadKey).toBe(SOLO_KEY);
    const second = await aliceCaller().listThreads({
      limit: 2,
      cursor: { date: last?.latest.date ?? null, id: last?.latest.id ?? 0 },
    });
    // wycena + the undated group; exactly 2 rows => no extra => done.
    expect(second.threads.map((t) => t.threadKey)).toEqual([
      THREAD_KEY,
      UNDATED_KEY,
    ]);
    expect(second.hasMore).toBe(false);
    // The null-date cursor (the undated group's position) exhausts the set.
    const undatedLast = second.threads[1];
    const third = await aliceCaller().listThreads({
      limit: 2,
      cursor: { date: null, id: undatedLast?.latest.id ?? 0 },
    });
    expect(third.threads).toHaveLength(0);
    expect(third.hasMore).toBe(false);
  });

  it("listThreads never re-surfaces a thread across pages (cursor filters AFTER ranking)", async () => {
    // Walk every group one page at a time. The wycena thread's older
    // members (m1, m2) sit BELOW the cursor once its latest (m4) was
    // shown — a pre-ranking cursor would re-group them and re-surface
    // the thread; the post-ranking cursor must not.
    const seenKeys: Array<string | null> = [];
    let cursor: { date: Date | null; id: number } | null = null;
    for (let page = 0; page < 5; page++) {
      const result = await aliceCaller().listThreads({
        limit: 1,
        ...(cursor ? { cursor } : {}),
      });
      if (result.threads.length === 0) break;
      for (const t of result.threads) seenKeys.push(t.threadKey);
      const lastLatest = result.threads[result.threads.length - 1]?.latest;
      cursor = { date: lastLatest?.date ?? null, id: lastLatest?.id ?? 0 };
    }
    expect(seenKeys).toEqual([null, SOLO_KEY, THREAD_KEY, UNDATED_KEY]);
    expect(new Set(seenKeys.map(String)).size).toBe(seenKeys.length);
  });

  it("scopes listThreads to the caller's credentials", async () => {
    const bobPage = await caller(bob).listThreads({});
    expect(bobPage.threads).toHaveLength(1);
    expect(bobPage.threads[0]).toMatchObject({
      threadKey: BOB_KEY,
      messageCount: 1,
    });
    // Erin has no credential — empty page without querying.
    const erinPage = await caller(erin).listThreads({});
    expect(erinPage).toEqual({ threads: [], hasMore: false });
  });

  it("denies non-employees (the employeeProcedure gate)", async () => {
    await expect(
      caller(carol, "normal").thread({ key: THREAD_KEY }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      caller(carol, "normal").listThreads({}),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});