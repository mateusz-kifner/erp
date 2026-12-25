// Integration tests for the step 6.4 S7 draft lifecycle against a
// REAL Postgres: saveDraft (the upsert behind compose + autosave —
// §4.4 "debounced autosave ... explicit save button": create shape,
// repeated same-id overwrite, PATCH semantics, the §4.4 reply-threading
// carry), listDrafts (Drafts-folder only, last-edited ordering, keyset
// pagination, the optional assigned-credential filter, the seeded
// draft's rendering shape) and discardDraft (the FK-ordered purge +
// the "discard only discards drafts" invariant) — plus the
// credential-scoping rule, the employeeProcedure gate and the denials
// (foreign/unknown/non-draft ids, unassigned credentials, unresolvable
// reply targets).
//
// The send-side consumption (features/email ./send.ts calls
// discardDraft after the Sent row persists) is proven in
// features/email/src/router.send-drafts.integration.test.ts.
//
// GATED (plan §7 DB-skip convention): every test skips unless
// DATABASE_URL points at a MIGRATED throwaway database. Driver used
// for the stage proof (recorded in the S7 commit + stage report):
//
//   docker run -d --name email-s7-proof \
//     -e POSTGRES_PASSWORD=postgres -p 55446:5432 docker.io/library/postgres:16-alpine
//   docker exec email-s7-proof psql -U postgres -c 'CREATE DATABASE email_s7_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55446/email_s7_test pnpm db:migrate
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55446/email_s7_test \
//     pnpm --filter @bluevoid/email-message test
//
// Fixtures are RUN-namespaced (the S2–S5 suites' precedent); afterAll
// removes every row the file created (joins first — FK order).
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

import { emailMessageRouter } from "./router";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s7-alice-${RUN}`; // employee WITH a credential
const bob = `s7-bob-${RUN}`; // employee, a DIFFERENT credential
const carol = `s7-carol-${RUN}`; // normal role — role-gate denial
const erin = `s7-erin-${RUN}`; // employee WITHOUT any credential
const ALICE_IMAP = `s7-alice-imap-${RUN}@example.invalid`;
const BOB_IMAP = `s7-bob-imap-${RUN}@example.invalid`;

const ROOT_ID = `<s7-thread-root-${RUN}@fake.local>`;
const REPLY_ID = `<s7-thread-reply-${RUN}@fake.local>`;
const THREAD_KEY = ROOT_ID;
const BOB_DRAFT_SUBJECT = `S7 bob private draft ${RUN}`;
// The fixture's seeded-shape draft (below): no Message-ID, empty `to`,
// normalizeSubject thread key — the S1b seed draft's exact shape.
const SEEDED_SHAPED_SUBJECT = `S7 kubiki z logo — robocza odpowiedź ${RUN}`;

type Caller = ReturnType<typeof emailMessageRouter.createCaller>;
const caller = (userId: string, role = "employee"): Caller =>
  emailMessageRouter.createCaller({ session: { user: { id: userId, role } } });

let aliceCredentialId = 0;
let bobCredentialId = 0;
let fileId = 0;
let orderId = 0;
let rootMessageId = 0;
let replyMessageId = 0;
let bobMessageId = 0;
let seededShapedDraftId = 0;
let aliceSentRowId = 0;
let bobDraftId = 0;
const messageIds: number[] = [];

beforeAll(async () => {
  if (!hasDatabase) return;
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "S7 Alice", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "S7 Bob", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "S7 Carol", email: `${carol}@example.com`, role: "normal" },
    { id: erin, name: "S7 Erin", email: `${erin}@example.com`, role: "employee" },
  ]);

  const [aliceCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: ALICE_IMAP,
      protocol: "imap",
      password: "s7-secret",
    })
    .returning();
  const [bobCred] = await db
    .insert(email_credentials)
    .values({
      host: "imap.example.invalid",
      port: 993,
      user: BOB_IMAP,
      protocol: "imap",
      password: "s7-secret-2",
    })
    .returning();
  if (!aliceCred || !bobCred) throw new Error("S7 seed: credentials insert failed");
  aliceCredentialId = aliceCred.id;
  bobCredentialId = bobCred.id;
  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    { emailCredentialsId: bobCredentialId, userId: bob },
  ]);

  // The discardDraft join-purge payloads: one files row + one orders row
  // (both must SURVIVE the purge — join rows go, referenced rows stay;
  // the S4/permanentDelete parity rule).
  const [file] = await db
    .insert(files)
    .values({ size: 123, filepath: `s7-proof/${RUN}/attachment.eml` })
    .returning({ id: files.id });
  const [order] = await db
    .insert(orders)
    .values({ name: `S7 proof order ${RUN}` })
    .returning({ id: orders.id });
  if (!file || !order) throw new Error("S7 seed: files/orders insert failed");
  fileId = file.id;
  orderId = order.id;

  // The reply-target fixture — a 2-message thread mirroring the S5/S6
  // suites' shape (root + reply carrying the chain), under alice.
  // Plus: alice's Sent row (the non-draft denial), bob's INBOX row (the
  // foreign-reply-target denial), bob's OWN draft (the scope denial)
  // and the seeded-shape draft — all inserted directly: the fixtures
  // predate any S7 procedure call.
  const inserted = await db
    .insert(email_messages)
    .values([
      {
        subject: "S7 kampania — root",
        from: "Jan Kowalski <jan@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-20T09:00:00.000Z"),
        html: "<p>Root.</p>",
        text: "Root text.",
        messageId: ROOT_ID,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        threadKey: ROOT_ID,
      },
      {
        subject: "Re: S7 kampania — root",
        from: "Jan Kowalski <jan@example.com>",
        to: ALICE_IMAP,
        date: new Date("2026-12-21T10:00:00.000Z"),
        html: "<p>Reply.</p>",
        text: "Reply text.",
        messageId: REPLY_ID,
        mailbox: "INBOX",
        clientUser: ALICE_IMAP,
        inReplyTo: ROOT_ID,
        messageReferences: ROOT_ID,
        threadKey: ROOT_ID,
      },
      {
        subject: "S7 alice sent row",
        from: ALICE_IMAP,
        to: "jan@example.com",
        date: new Date("2026-12-19T09:00:00.000Z"),
        text: "Sent content.",
        messageId: `<s7-sent-${RUN}@fake.local>`,
        mailbox: "Sent",
        clientUser: ALICE_IMAP,
      },
      {
        subject: "S7 bob private",
        from: "bob@example.com",
        to: BOB_IMAP,
        date: new Date("2026-12-22T08:00:00.000Z"),
        text: "Bob only.",
        messageId: `<s7-bob-${RUN}@fake.local>`,
        mailbox: "INBOX",
        clientUser: BOB_IMAP,
      },
      {
        subject: BOB_DRAFT_SUBJECT,
        from: BOB_IMAP,
        to: "",
        date: new Date("2026-12-22T09:00:00.000Z"),
        text: "Bob's draft.",
        messageId: null,
        mailbox: "Drafts",
        clientUser: BOB_IMAP,
        threadKey: BOB_DRAFT_SUBJECT.toLowerCase(),
      },
      {
        // The seeded-shape draft (S1b's exact field set): no Message-ID
        // (the normalizeSubject fallback branch), empty `to`, display-
        // name From, DB-only (no uid/validity).
        subject: SEEDED_SHAPED_SUBJECT,
        from: "Biuro <biuro@example.invalid>",
        to: "",
        date: new Date("2026-12-24T08:00:00.000Z"),
        html: "<p>wstęp: dopytać event managera o dokładny termin.</p>",
        text: "wstep: dopytac event managera o dokladny termin.",
        messageId: null,
        messageUid: null,
        mailbox: "Drafts",
        clientUser: ALICE_IMAP,
        headerLines: [],
        seen: false,
        starred: false,
        threadKey: SEEDED_SHAPED_SUBJECT.toLowerCase(),
      },
    ])
    .returning({ id: email_messages.id });
  for (const row of inserted) messageIds.push(row.id);

  // Resolve the fixture ids by their known messageIds.
  const byMessageId = await db
    .select({
      id: email_messages.id,
      messageId: email_messages.messageId,
      subject: email_messages.subject,
    })
    .from(email_messages)
    .where(inArray(email_messages.id, messageIds));
  for (const row of byMessageId) {
    if (row.messageId === ROOT_ID) rootMessageId = row.id;
    else if (row.messageId === REPLY_ID) replyMessageId = row.id;
    else if (row.messageId === `<s7-bob-${RUN}@fake.local>`) bobMessageId = row.id;
    else if (row.subject === SEEDED_SHAPED_SUBJECT) seededShapedDraftId = row.id;
    else if (row.subject === "S7 alice sent row") aliceSentRowId = row.id;
    else if (row.subject === BOB_DRAFT_SUBJECT) bobDraftId = row.id;
  }
  if (
    !rootMessageId ||
    !replyMessageId ||
    !bobMessageId ||
    !seededShapedDraftId ||
    !aliceSentRowId ||
    !bobDraftId
  )
    throw new Error("S7 seed: message insert failed");
});

afterAll(async () => {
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

describe.skipIf(!hasDatabase)("emailMessageRouter S7 drafts", () => {
  const aliceCaller = () => caller(alice);

  /** Track every row the tests create so afterAll can purge it. */
  async function track(id: number) {
    messageIds.push(id);
  }

  /** Count the rows under one client_user + folder. */
  async function countRows(clientUser: string, mailbox: string) {
    const db = getDb();
    const rows = await db
      .select({ id: email_messages.id })
      .from(email_messages)
      .where(
        and(
          eq(email_messages.clientUser, clientUser),
          eq(email_messages.mailbox, mailbox),
        ),
      );
    return rows.length;
  }

  it("saveDraft creates the §3.2/§4.4 draft shape", async () => {
    const created = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
      to: ["client@example.com", "  anna@example.com  "],
      subject: "Re: Kubiki z logo — robocza odpowiedź",
      html: "<p>treść robocza</p>",
      text: "tresc robocza",
    });
    await track(created.id);

    expect(created.mailbox).toBe("Drafts");
    expect(created.clientUser).toBe(ALICE_IMAP);
    expect(created.from).toBe(ALICE_IMAP);
    // No Message-ID until send assigns one (§4.4) — the seeded draft's
    // shape (S1b).
    expect(created.messageId).toBeNull();
    expect(created.messageUid).toBeNull();
    expect(created.uidValidity).toBeNull();
    // The thread key falls back to normalizeSubject (the derivation's
    // third branch — prefix-stripping + case-fold + trim).
    expect(created.threadKey).toBe("kubiki z logo — robocza odpowiedź");
    // Recipients: trimmed, ", "-joined (the column/header shape).
    expect(created.to).toBe("client@example.com, anna@example.com");
    expect(created.subject).toBe("Re: Kubiki z logo — robocza odpowiedź");
    expect(created.html).toBe("<p>treść robocza</p>");
    expect(created.seen).toBe(false);
    expect(created.starred).toBe(false);
    expect(created.createdById).toBe(alice);
    expect(created.updatedById).toBe(alice);
    expect(created.date).toBeInstanceOf(Date);

    // Visible through listDrafts, and NOT through the other folders'
    // lists (the mailbox pinning).
    const drafts = await aliceCaller().listDrafts({});
    expect(drafts.messages.map((m) => m.id)).toContain(created.id);
    const inbox = await aliceCaller().list({ mailbox: "INBOX" });
    expect(inbox.messages.map((m) => m.id)).not.toContain(created.id);
  });

  it("an empty saveDraft creates a keyless draft (the S5 singleton rule)", async () => {
    const created = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
    });
    await track(created.id);

    expect(created.mailbox).toBe("Drafts");
    expect(created.subject).toBeNull();
    expect(created.to).toBeNull();
    // Nothing to group on => no key; listThreads' COALESCE(thread_key,
    // id::text) partition then renders it as its own singleton group.
    expect(created.threadKey).toBeNull();
    expect(created.messageId).toBeNull();
  });

  it("autosave overwrites: repeated same-id saves replace the row (the plan's proof bar)", async () => {
    const created = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
      to: ["client@example.com"],
      subject: "S7 autosave v1",
      html: "<p>v1</p>",
      text: "v1",
    });
    await track(created.id);

    // Three autosave beats on the SAME id (the client debounces at 2 s —
    // the server side is exactly this overwrite), each replacing the
    // content; the row identity and count never change.
    await aliceCaller().saveDraft({
      id: created.id,
      credentialId: aliceCredentialId,
      to: ["client@example.com"],
      subject: "S7 autosave v2",
      html: "<p>v2</p>",
      text: "v2",
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    const final = await aliceCaller().saveDraft({
      id: created.id,
      credentialId: aliceCredentialId,
      to: ["client@example.com", "extra@example.com"],
      subject: "S7 autosave v3",
      html: "<p>v3</p>",
      text: "v3",
    });

    expect(final.id).toBe(created.id); // upsert, never a new row
    expect(final.subject).toBe("S7 autosave v3");
    expect(final.html).toBe("<p>v3</p>");
    expect(final.to).toBe("client@example.com, extra@example.com");
    // date = last-saved (the drafts list orders by most-recent edit).
    expect(final.date).toBeInstanceOf(Date);
    expect(final.date?.getTime()).toBeGreaterThanOrEqual(
      created.date?.getTime() ?? 0,
    );
    expect(final.updatedById).toBe(alice);

    // Still exactly ONE draft row for that id (no duplicates), and the
    // list reflects the final content.
    const db = getDb();
    const rows = await db
      .select({ id: email_messages.id })
      .from(email_messages)
      .where(
        and(
          eq(email_messages.clientUser, ALICE_IMAP),
          eq(email_messages.mailbox, "Drafts"),
          eq(email_messages.id, created.id),
        ),
      );
    expect(rows).toHaveLength(1);
    const drafts = await aliceCaller().listDrafts({});
    expect(drafts.messages.filter((m) => m.id === created.id)).toHaveLength(1);
  });

  it("update has PATCH semantics — omitted fields keep their stored value", async () => {
    const created = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
      to: ["client@example.com"],
      subject: "S7 patch base",
      html: "<p>base html</p>",
      text: "base text",
    });
    await track(created.id);

    // A partial save (only the body changed) must NOT blank to/subject.
    const updated = await aliceCaller().saveDraft({
      id: created.id,
      credentialId: aliceCredentialId,
      html: "<p>edited</p>",
    });
    expect(updated.subject).toBe("S7 patch base");
    expect(updated.to).toBe("client@example.com");
    expect(updated.text).toBe("base text");
    expect(updated.html).toBe("<p>edited</p>");

    // A cleared recipient list overwrites to null (PATCH: present, empty).
    const cleared = await aliceCaller().saveDraft({
      id: created.id,
      credentialId: aliceCredentialId,
      to: [],
    });
    expect(cleared.to).toBeNull();
  });

  it("a reply draft carries the threading columns (§4.4 carry rule)", async () => {
    const created = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
      to: ["jan@example.com"],
      subject: "Re: S7 kampania — root",
      html: "<p>dopytać</p>",
      replyToMessageId: replyMessageId,
    });
    await track(created.id);

    // The shared S5-handoff derivation (buildReplyHeaders): In-Reply-To
    // = the target's Message-ID, References = the target's chain + its
    // own ID, thread_key = the first reference (the thread's root).
    expect(created.inReplyTo).toBe(REPLY_ID);
    expect(created.messageReferences).toBe(`${ROOT_ID} ${REPLY_ID}`);
    expect(created.threadKey).toBe(THREAD_KEY);
    expect(created.messageId).toBeNull(); // still no own ID — drafts don't

    // An autosave WITHOUT replyToMessageId keeps the stored chain, and
    // the key stays stable across a subject edit (references dominate).
    const edited = await aliceCaller().saveDraft({
      id: created.id,
      credentialId: aliceCredentialId,
      subject: "Re: S7 kampania — root (poprawka)",
      html: "<p>dopytać v2</p>",
    });
    expect(edited.inReplyTo).toBe(REPLY_ID);
    expect(edited.messageReferences).toBe(`${ROOT_ID} ${REPLY_ID}`);
    expect(edited.threadKey).toBe(THREAD_KEY);
  });

  it("an unresolvable reply target => NOT_FOUND, nothing persisted (foreign/unknown)", async () => {
    const before = await countRows(ALICE_IMAP, "Drafts");
    await expect(
      aliceCaller().saveDraft({
        credentialId: aliceCredentialId,
        subject: "S7 forged reply",
        html: "<p>x</p>",
        replyToMessageId: bobMessageId, // bob's message — foreign
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      aliceCaller().saveDraft({
        credentialId: aliceCredentialId,
        subject: "S7 ghost reply",
        html: "<p>x</p>",
        replyToMessageId: 999_999_999,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // No draft row was created by either denial.
    const after = await countRows(ALICE_IMAP, "Drafts");
    expect(after).toBe(before);
  });

  it("update cannot touch foreign / unknown / non-draft rows (NOT_FOUND, existence hidden)", async () => {
    // Alice's own Sent row — NOT a draft: the id must not overwrite it.
    await expect(
      aliceCaller().saveDraft({
        id: aliceSentRowId,
        credentialId: aliceCredentialId,
        subject: "S7 hijack",
        html: "<p>x</p>",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Bob's draft — foreign.
    await expect(
      aliceCaller().saveDraft({
        id: bobDraftId,
        credentialId: aliceCredentialId,
        subject: "S7 hijack",
        html: "<p>x</p>",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Unknown id.
    await expect(
      aliceCaller().saveDraft({
        id: 999_999_999,
        credentialId: aliceCredentialId,
        subject: "S7 ghost",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // An unassigned credential 404s before any write (even on create).
    await expect(
      aliceCaller().saveDraft({
        credentialId: bobCredentialId,
        subject: "S7 forged owner",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Nothing changed: bob's draft and alice's Sent row survive.
    const bobAfter = await caller(bob).listDrafts({});
    const bobDraftAfter = bobAfter.messages.find(
      (m) => m.subject === BOB_DRAFT_SUBJECT,
    );
    expect(bobDraftAfter?.subject).toBe(BOB_DRAFT_SUBJECT);
    const sentAfter = await aliceCaller().list({ mailbox: "Sent", limit: 100 });
    expect(sentAfter.messages.some((m) => m.subject === "S7 hijack")).toBe(false);
  });

  it("listDrafts renders the seeded draft shape, Drafts-only, last-edited first", async () => {
    const older = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
      subject: "S7 drafts list older",
      html: "<p>older html</p>",
      text: "older text",
    });
    await track(older.id);
    const newer = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
      subject: "S7 drafts list newer",
      html: "<p>newer html</p>",
      text: "newer text",
    });
    await track(newer.id);

    const result = await aliceCaller().listDrafts({});
    const ids = result.messages.map((m) => m.id);
    expect(ids).toContain(older.id);
    expect(ids).toContain(newer.id);
    // Drafts-folder only: never alice's INBOX/Sent rows...
    expect(ids).not.toContain(aliceSentRowId);
    // ...never bob's draft.
    expect(ids).not.toContain(bobDraftId);

    // Last-edited first (date DESC): newer was saved after older.
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));

    // The seeded draft's exact shape renders correctly (the kickoff's
    // bar): no Message-ID, empty `to`, the normalizeSubject thread key,
    // derived snippet (from text), hasAttachment false — and NO full
    // bodies (the S2 list-item payload shape).
    const seeded = result.messages.find((m) => m.id === seededShapedDraftId);
    expect(seeded).toBeDefined();
    expect(seeded?.to).toBe("");
    expect(seeded?.messageId).toBeNull();
    expect(seeded?.threadKey).toBe(SEEDED_SHAPED_SUBJECT.toLowerCase());
    expect(seeded?.snippet).toBe("wstep: dopytac event managera o dokladny termin.");
    expect(seeded?.hasAttachment).toBe(false);
    expect("html" in (seeded ?? {})).toBe(false);

    const newerItem = result.messages.find((m) => m.id === newer.id);
    expect(newerItem?.snippet).toBe("newer text");
    expect(newerItem?.threadKey).toBe("s7 drafts list newer");
    expect(result.hasMore).toBe(false);
  });

  it("listDrafts paginates with the S2 keyset cursor (limit=1 page walk)", async () => {
    // Five fresh drafts — the newest rows when the walk starts (the
    // suite is single-threaded; nothing else saves between creates).
    const ids: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const draft = await aliceCaller().saveDraft({
        credentialId: aliceCredentialId,
        subject: `S7 page walk ${i}`,
        html: `<p>page ${i}</p>`,
      });
      ids.push(draft.id);
      await track(draft.id);
    }

    // A limit-1 walk covers exactly the five, newest-first, then stops.
    const walked: number[] = [];
    let cursor: { date: Date | null; id: number } | null = null;
    for (;;) {
      const result = await aliceCaller().listDrafts({ limit: 1, cursor });
      expect(result.messages).toHaveLength(1);
      const first = result.messages[0];
      if (!first) {
        expect.unreachable();
        break;
      }
      walked.push(first.id);
      if (walked.length >= ids.length) break;
      if (!result.hasMore) break; // defensive — older rows exist here
      cursor = { date: first.date, id: first.id };
    }
    expect(walked).toEqual([...ids].reverse());
  });

  it("listDrafts narrows by assigned credential; unassigned => NOT_FOUND; credential-less => empty", async () => {
    const mine = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
      subject: "S7 per-account filter",
      html: "<p>x</p>",
    });
    await track(mine.id);

    const scoped = await aliceCaller().listDrafts({
      credentialId: aliceCredentialId,
    });
    expect(scoped.messages.map((m) => m.id)).toContain(mine.id);
    // Every draft row is Message-ID-less by definition (send assigns
    // one at consumption time).
    expect(scoped.messages.every((m) => m.messageId === null)).toBe(true);

    // Bob's credential is not assigned to alice.
    await expect(
      aliceCaller().listDrafts({ credentialId: bobCredentialId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Erin has no credential at all — an empty page, not an error.
    const erinsDrafts = await caller(erin).listDrafts({});
    expect(erinsDrafts).toEqual({ messages: [], hasMore: false });
  });

  it("discardDraft deletes the row and purges joins in FK order (referenced rows kept)", async () => {
    const db = getDb();
    const draft = await aliceCaller().saveDraft({
      credentialId: aliceCredentialId,
      subject: "S7 discard with joins",
      html: "<p>x</p>",
    });
    await track(draft.id);
    // A files join + an orders join on the draft (a draft that ever
    // carries attachments must not strand them).
    await db
      .insert(email_messages_to_files)
      .values([{ emailMessageId: draft.id, fileId }]);
    await db
      .insert(orders_to_email_messages)
      .values([{ orderId, emailMessageId: draft.id }]);

    const deleted = await aliceCaller().discardDraft({ id: draft.id });
    expect(deleted.id).toBe(draft.id);
    expect(deleted.mailbox).toBe("Drafts");

    const [gone] = await db
      .select()
      .from(email_messages)
      .where(eq(email_messages.id, draft.id));
    expect(gone).toBeUndefined();
    const fileJoins = await db
      .select()
      .from(email_messages_to_files)
      .where(eq(email_messages_to_files.emailMessageId, draft.id));
    expect(fileJoins).toHaveLength(0);
    const orderJoins = await db
      .select()
      .from(orders_to_email_messages)
      .where(eq(orders_to_email_messages.emailMessageId, draft.id));
    expect(orderJoins).toHaveLength(0);
    // The referenced files/orders rows SURVIVE (the S4 parity rule).
    const [fileRow] = await db.select().from(files).where(eq(files.id, fileId));
    const [orderRow] = await db.select().from(orders).where(eq(orders.id, orderId));
    expect(fileRow).toBeDefined();
    expect(orderRow).toBeDefined();
  });

  it("discardDraft hides foreign / unknown / non-draft ids (NOT_FOUND, nothing deleted)", async () => {
    // Bob's draft via alice — foreign.
    await expect(
      aliceCaller().discardDraft({ id: bobDraftId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Alice's Sent row via alice — NOT a draft.
    await expect(
      aliceCaller().discardDraft({ id: aliceSentRowId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Unknown id + credential-less caller.
    await expect(
      aliceCaller().discardDraft({ id: 999_999_999 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      caller(erin).discardDraft({ id: bobDraftId }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Nothing was deleted by any denial.
    const bobAfter = await caller(bob).listDrafts({});
    expect(
      bobAfter.messages.some((m) => m.subject === BOB_DRAFT_SUBJECT),
    ).toBe(true);
    const sentAfter = await aliceCaller().list({ mailbox: "Sent", limit: 100 });
    expect(sentAfter.messages.map((m) => m.id)).toContain(aliceSentRowId);
  });

  it("denies non-employees (the employeeProcedure gate)", async () => {
    await expect(
      caller(carol, "normal").saveDraft({
        credentialId: aliceCredentialId,
        subject: "S7 forged",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller(carol, "normal").listDrafts({})).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(
      caller(carol, "normal").discardDraft({ id: 1 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});