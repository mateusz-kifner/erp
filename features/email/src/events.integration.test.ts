// Integration tests for the step 6.4 S10 live-events surface against a
// REAL Postgres + the configurable fake IMAP server — the plan §7 row
// S10 Proof column: "integration test mirroring chat/events.integration.
// test.ts (tracked ids, resume replay, authz)". The structure mirrors
// the chat stage-B suite (features/chat/src/events.integration.test.ts);
// the fake IMAP fixture is the S9 router.sync copy made dynamic (the
// fixture-duplication convention), so the emit-from-engine path is
// proven end-to-end: `email.sync` (real mutation, real engine, real
// onEvent seam) → registry fan-out → subscription stream.
//
// Proven here:
//  1. live delivery — the engine's full event sequence (sync-start /
//     new-mail×N / progress / sync-done) reaches the subscriber in run
//     order; new-mail events carry tracked ids (= message ids), the
//     sync classes ride untracked;
//  2. scope + assignment filtering — a scoped subscription sees only
//     its credential (even when the subscriber IS assigned to the
//     syncing one); an unscoped subscription sees only its assigned
//     credentials (the firehose filter);
//  3. resume — Last-Event-ID replays exactly the missed new-mail
//     (ascending, tracked ids, no older rows, NO draft rows — replay
//     scope = live scope), then goes live; a non-numeric id skips the
//     replay but keeps the stream valid;
//  4. authz — sessionless/normal-role denials (FORBIDDEN), a foreign
//     credential scope (NOT_FOUND, existence hiding), a non-owner
//     subscriber receiving nothing live AND nothing on replay.
//
// The wire-level proofs (real SSE frames over /api/trpc against a
// running dev server) live in
// /home/tyfon/ERP_ARTIFACTS/step6-email-s10-report.md.
//
// GATED (plan §7 DB-skip convention): every test skips unless
// DATABASE_URL points at a MIGRATED throwaway database — the same gate
// and driver as router.sync.integration.test.ts (the email package's
// convention; the chat suite's CHAT_TEST_DATABASE_URL is chat's own).
// NEVER a real mail server: the credentials point at the in-test fake.
// Fixtures are RUN-namespaced and mailbox-isolated per test (the sync
// state is per (credential, mailbox), so the tests never race on
// cursors); afterAll removes every row the file created (plus the
// cached .eml files on disk).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isTrackedEnvelope } from "@trpc/server";
import net from "node:net";
import type { AddressInfo } from "node:net";
import { rm } from "node:fs/promises";
import { closeDb, getDb } from "@bluevoid/db";
import {
  email_credentials,
  email_credentials_to_users,
  users,
} from "@bluevoid/db";
import {
  email_messages,
  email_messages_to_files,
} from "@bluevoid/email-message/schema";
import { files } from "@bluevoid/file/schema";
import { and, eq, inArray } from "drizzle-orm";

import type { SyncEvent } from "./imap/sync";
import { emailRouter } from "./router";
import { emailEventHub } from "./registry";
import { emailSyncStates } from "./schema";
import { resolveEmailCacheFileName } from "./imap/utils";

const hasDatabase = Boolean(process.env.DATABASE_URL);

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `s10e-alice-${RUN}`; // employee, assigned to credential A
const bob = `s10e-bob-${RUN}`; // employee, assigned to A AND B (scope filter)
const carol = `s10e-carol-${RUN}`; // normal role, assigned to A (role-gate purity)
const dave = `s10e-dave-${RUN}`; // employee, assigned to NOTHING (non-owner)
const ALICE_IMAP_USER = `s10e-alice-imap-${RUN}@example.invalid`;
const BOB_IMAP_USER = `s10e-bob-imap-${RUN}@example.invalid`;
const CREDENTIAL_PASSWORD = `s10e-secret-${RUN}`;

const USER_IDS = [alice, bob, carol, dave];

/** Plain-text fixture message (the S9 empty-attachments path). */
function buildEml(uid: number, subject: string): Buffer {
  const lines = [
    "From: Jan Kowalski <jan@example.com>",
    "To: BlueVoid Admin <admin@bluevoid.local>",
    `Subject: ${subject}`,
    "Date: Sun, 20 Dec 2026 09:00:00 +0000",
    `Message-ID: <s10e-msg-${uid}@fake.local>`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
    "",
    `Treść wiadomości testowej (uid ${uid}).`,
    "",
  ];
  return Buffer.from(lines.join("\r\n"), "utf8");
}

type FixtureMessage = { uid: number; seen: boolean; raw: Buffer };

// MUTABLE message set — the tests grow it between syncs (the resume
// proof needs "mail arrives while the subscriber is away"). The
// handlers read it fresh per command.
let MESSAGES: FixtureMessage[] = [];

/** Replace the served message set with uids 1..count. */
function resetMessages(count: number): void {
  MESSAGES = Array.from({ length: count }, (_, i) => ({
    uid: i + 1,
    seen: false,
    raw: buildEml(i + 1, `S10E message ${i + 1}`),
  }));
}

/** Append one message with an explicit uid (must be > every synced uid). */
function addMessage(uid: number, subject = `S10E message ${uid}`): void {
  MESSAGES.push({ uid, seen: false, raw: buildEml(uid, subject) });
}

const MAILBOXES = ["INBOX", "Sent", "Archive", "Work"];
const UID_VALIDITY = 1;

async function startFakeImap() {
  const server = net.createServer((socket) => {
    let buffer = "";
    socket.write("* OK fake-events-imap ready\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      let nl = buffer.indexOf("\r\n");
      while (nl !== -1) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 2);
        if (line) handleLine(socket, line);
        nl = buffer.indexOf("\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

function handleLine(socket: net.Socket, line: string): void {
  const space = line.indexOf(" ");
  const tag = space === -1 ? line : line.slice(0, space);
  let rest = space === -1 ? "" : line.slice(space + 1);
  if (rest.toUpperCase().startsWith("UID ")) rest = rest.slice(4);
  const sp = rest.indexOf(" ");
  const cmd = (sp === -1 ? rest : rest.slice(0, sp)).toUpperCase();
  const args = sp === -1 ? "" : rest.slice(sp + 1);
  const send = (s: string) => socket.write(s);

  switch (cmd) {
    case "CAPABILITY":
      send("* CAPABILITY IMAP4rev1\r\n");
      send(`${tag} OK done\r\n`);
      break;
    case "NAMESPACE":
      send('* NAMESPACE (("" ".")) NIL NIL\r\n');
      send(`${tag} OK done\r\n`);
      break;
    case "LOGIN":
      send(`${tag} OK done\r\n`);
      break;
    case "LOGOUT":
      send("* BYE closing\r\n");
      send(`${tag} OK done\r\n`);
      socket.end();
      break;
    case "SELECT":
    case "EXAMINE":
      send(`* ${MESSAGES.length} EXISTS\r\n`);
      send("* 0 RECENT\r\n");
      send("* FLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)\r\n");
      send(
        "* OK [PERMANENTFLAGS (\\Seen \\Answered \\Flagged \\Deleted \\Draft)] Limited\r\n",
      );
      send(`* OK [UIDVALIDITY ${UID_VALIDITY}] UIDs valid\r\n`);
      send(`* OK [UIDNEXT ${MESSAGES.length + 1}] Next UID\r\n`);
      send(`${tag} OK [READ-WRITE] done\r\n`);
      break;
    case "LIST": {
      const tokens = (args.match(/"([^"]*)"|(\S+)/g) ?? []).map((p) =>
        p.startsWith('"') ? p.slice(1, -1) : p,
      );
      const pattern = tokens[1] ?? "";
      const matched =
        pattern === "*"
          ? MAILBOXES
          : MAILBOXES.includes(pattern)
            ? [pattern]
            : [];
      for (const name of matched) {
        send(`* LIST (\\HasNoChildren) "." ${name}\r\n`);
      }
      send(`${tag} OK done\r\n`);
      break;
    }
    case "LSUB":
      send(`${tag} OK done\r\n`);
      break;
    case "STATUS": {
      const match = args.match(/^"?([^"\s]+)"?\s+\((.*)\)\s*$/);
      const path = match?.[1];
      if (!path || !MAILBOXES.includes(path)) {
        send(`${tag} NO [NONEXISTENT] Mailbox does not exist\r\n`);
        break;
      }
      send(
        `* STATUS ${path} (MESSAGES ${MESSAGES.length} UIDNEXT ${MESSAGES.length + 1} UIDVALIDITY ${UID_VALIDITY})\r\n`,
      );
      send(`${tag} OK done\r\n`);
      break;
    }
    case "SEARCH": {
      // The engine only ever sends `SEARCH UID N:*`.
      let from = 1;
      if (args.toUpperCase().startsWith("UID ")) {
        const spec = args.slice(4).trim();
        const nums = spec.split(":")[0] ?? "";
        const parsed = Number.parseInt(nums, 10);
        from = Number.isFinite(parsed) ? parsed : 1;
      }
      const uids = MESSAGES.map((m) => m.uid).filter((uid) => uid >= from);
      send(uids.length ? `* SEARCH ${uids.join(" ")}\r\n` : "* SEARCH\r\n");
      send(`${tag} OK done\r\n`);
      break;
    }
    case "FETCH": {
      const match = args.match(/^(\d+)\s+\((.*)\)\s*$/);
      const message = MESSAGES.find(
        (m) => m.uid === Number.parseInt(match?.[1] ?? "", 10),
      );
      if (!match || !message) {
        send(`${tag} NO [UNAVAILABLE] not found\r\n`);
        break;
      }
      const items = match[2] ?? "";
      if (/body(\.peek)?\[\]/i.test(items)) {
        send(`* ${message.uid} FETCH (BODY[] {${message.raw.length}}\r\n`);
        socket.write(message.raw);
        send(")\r\n");
      } else {
        send(
          `* ${message.uid} FETCH (FLAGS (${message.seen ? "\\Seen" : ""}) UID ${message.uid})\r\n`,
        );
      }
      send(`${tag} OK done\r\n`);
      break;
    }
    default:
      send(`${tag} BAD unknown command\r\n`);
  }
}

// ---------------------------------------------------------------------------
// Subscription harness (the chat events.integration.test.ts pattern)
// ---------------------------------------------------------------------------

type Caller = ReturnType<typeof emailRouter.createCaller>;

/** Context for a seeded user — the shape employeeProcedure reads. */
const employeeCtx = (userId: string, role = "employee") => ({
  session: { user: { id: userId, role } },
});

const employeeCaller = (userId: string, role = "employee"): Caller =>
  emailRouter.createCaller(employeeCtx(userId, role));

const sessionlessCaller = (): Caller =>
  emailRouter.createCaller({ session: null });

/**
 * A firehose event as it surfaces through createCaller: tracked
 * new-mail envelopes unwrapped, with the SSE id preserved for asserts.
 */
type UnwrappedEvent = SyncEvent & { id?: string };

/** A new-mail event with the unwrapped SSE id (the resume cursor). */
type UnwrappedNewMail = Extract<SyncEvent, { type: "new-mail" }> & {
  id?: string;
};

function unwrap(raw: unknown): UnwrappedEvent {
  if (isTrackedEnvelope(raw)) {
    const [id, data] = raw;
    return { ...(data as UnwrappedEvent), id };
  }
  return raw as UnwrappedEvent;
}

type Subscription = {
  events: UnwrappedEvent[];
  /** Simulated disconnect: signal abort → queue close → finally → unregister. */
  stop: () => Promise<void>;
};

/**
 * Starts a subscription and collects events in the background. NOTE:
 * createCaller is async — the generator exists only after the call
 * resolves, and its body (with it the hub registration) runs on the
 * first pull, so callers must `await waitForSubscribers(...)` before
 * triggering syncs: registration is then provably done (the chat
 * harness awaited the presence snapshot for this; email's stream is
 * silent until the first event — the hub's subscriberCount is the
 * in-band signal, a recorded registry decision).
 *
 * Disconnect simulation mirrors the wire: the caller's signal aborts →
 * the resolver's onAbort closes the queue → the generator completes →
 * finally unregisters. (The chat harness's two traps — the signal
 * option is createCaller's SECOND argument, and a bare gen.return()
 * deadlocks on the parked next() — are encoded here the same way.)
 */
async function subscribe(
  ctx: ReturnType<typeof employeeCtx>,
  input: { credentialId?: number; lastEventId?: string } = {},
): Promise<Subscription> {
  const events: UnwrappedEvent[] = [];
  const abort = new AbortController();
  const caller = emailRouter.createCaller(ctx, { signal: abort.signal });
  const gen = (await caller.events.subscribe(input)) as AsyncGenerator<unknown>;
  const loop = (async () => {
    try {
      for await (const raw of gen) {
        events.push(unwrap(raw));
      }
    } catch {
      // A denied/aborted subscription surfaces here; the assertions
      // drive the expectations, the loop just stops collecting.
    }
  })();
  return {
    events,
    stop: async () => {
      abort.abort();
      await loop;
    },
  };
}

/** Wait until the hub holds at least `n` live registrations. */
async function waitForSubscribers(n: number, timeoutMs = 8_000): Promise<void> {
  const start = Date.now();
  while (emailEventHub.subscriberCount() < n) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${n} live subscribers`);
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function waitFor<T>(
  what: string,
  probe: () => T | undefined,
  timeoutMs = 8_000,
): Promise<T> {
  const start = Date.now();
  for (;;) {
    const found = probe();
    if (found !== undefined) return found;
    if (Date.now() - start > timeoutMs) {
      throw new Error(`Timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const newMails = (sub: Subscription): UnwrappedNewMail[] =>
  sub.events.filter((e): e is UnwrappedNewMail => e.type === "new-mail");

const newMailOfUid = (sub: Subscription, uid: number) =>
  newMails(sub).find((e) => e.uid === uid);

const gracePeriod = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Subscription denial surfaces either as a rejected caller promise
 * (middleware throws before a generator exists — the chat note) or as
 * an error on the generator's first pull (the resolver's own scope
 * check) — accept both shapes, assert the code either way.
 */
async function expectDenied(
  start: () => Promise<unknown>,
  code: string,
): Promise<void> {
  try {
    const value = await start();
    if (
      value !== null &&
      typeof value === "object" &&
      Symbol.asyncIterator in value
    ) {
      for await (const chunk of value as AsyncIterable<unknown>) {
        void chunk;
      }
    }
    expect.unreachable(`expected a ${code} denial`);
  } catch (error) {
    expect(error).toMatchObject({ code });
  }
}

/** The stored message id of one synced fixture message. */
async function messageIdOf(
  clientUser: string,
  mailbox: string,
  uid: number,
): Promise<number> {
  const [row] = await getDb()
    .select({ id: email_messages.id })
    .from(email_messages)
    .where(
      and(
        eq(email_messages.clientUser, clientUser),
        eq(email_messages.mailbox, mailbox),
        eq(email_messages.messageUid, uid),
      ),
    )
    .limit(1);
  if (!row) throw new Error(`fixture message missing: ${clientUser}/${mailbox}/${uid}`);
  return row.id;
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

let fake: Awaited<ReturnType<typeof startFakeImap>>;
let aliceCredentialId = 0;
let bobCredentialId = 0;

beforeAll(async () => {
  if (!hasDatabase) return;
  fake = await startFakeImap();
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "S10E Alice", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "S10E Bob", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "S10E Carol", email: `${carol}@example.com`, role: "normal" },
    { id: dave, name: "S10E Dave", email: `${dave}@example.com`, role: "employee" },
  ]);
  const [aCred] = await db
    .insert(email_credentials)
    .values({
      host: "127.0.0.1",
      port: fake.port,
      user: ALICE_IMAP_USER,
      protocol: "imap",
      password: CREDENTIAL_PASSWORD,
      secure: false,
    })
    .returning();
  const [bCred] = await db
    .insert(email_credentials)
    .values({
      host: "127.0.0.1",
      port: fake.port,
      user: BOB_IMAP_USER,
      protocol: "imap",
      password: CREDENTIAL_PASSWORD,
      secure: false,
    })
    .returning();
  if (!aCred || !bCred) throw new Error("S10E seed: credentials insert failed");
  aliceCredentialId = aCred.id;
  bobCredentialId = bCred.id;
  await db.insert(email_credentials_to_users).values([
    { emailCredentialsId: aliceCredentialId, userId: alice },
    // bob holds BOTH credentials — the scope-filter proof needs him
    // assigned to the credential his scoped subscription ignores.
    { emailCredentialsId: aliceCredentialId, userId: bob },
    { emailCredentialsId: bobCredentialId, userId: bob },
    // carol is assigned too — her denial must come from the ROLE gate.
    { emailCredentialsId: aliceCredentialId, userId: carol },
    // dave is assigned NOTHING — the non-owner proofs.
  ]);
});

afterAll(async () => {
  if (!hasDatabase) return;
  await cleanup().catch(() => {});
  await fake.close();
  await closeDb();
});

async function cleanup() {
  const db = getDb();

  // Every fixture message (both IMAP users' transfers, all mailboxes).
  const fixtureUsers = [ALICE_IMAP_USER, BOB_IMAP_USER];
  const messages = await db
    .select({ id: email_messages.id })
    .from(email_messages)
    .where(inArray(email_messages.clientUser, fixtureUsers));
  for (const row of messages) {
    const links = await db
      .select({
        fileId: email_messages_to_files.fileId,
        filepath: files.filepath,
      })
      .from(email_messages_to_files)
      .innerJoin(files, eq(files.id, email_messages_to_files.fileId))
      .where(eq(email_messages_to_files.emailMessageId, row.id));
    await db
      .delete(email_messages_to_files)
      .where(eq(email_messages_to_files.emailMessageId, row.id));
    for (const link of links) {
      await db.delete(files).where(eq(files.id, link.fileId));
      await rm(link.filepath, { force: true });
    }
  }
  await db
    .delete(email_messages)
    .where(inArray(email_messages.clientUser, fixtureUsers));

  // Sync states + credentials + joins + users.
  const credentials = await db
    .select({ id: email_credentials.id })
    .from(email_credentials)
    .where(inArray(email_credentials.user, fixtureUsers));
  const credentialIds = credentials.map((row) => row.id);
  if (credentialIds.length > 0) {
    await db
      .delete(emailSyncStates)
      .where(inArray(emailSyncStates.emailCredentialsId, credentialIds));
    await db
      .delete(email_credentials_to_users)
      .where(
        inArray(email_credentials_to_users.emailCredentialsId, credentialIds),
      );
    await db
      .delete(email_credentials)
      .where(inArray(email_credentials.id, credentialIds));
  }
  await db.delete(users).where(inArray(users.id, USER_IDS));

  // The transfer's .eml cache for both fixture accounts (uids 1-8 —
  // the widest set any test in this file syncs).
  for (const user of fixtureUsers) {
    for (const uid of ["1", "2", "3", "4", "5", "6", "7", "8"]) {
      const { outputFilePath } = resolveEmailCacheFileName(
        { user, pass: CREDENTIAL_PASSWORD },
        uid,
      );
      await rm(outputFilePath, { force: true });
    }
  }
}

// ---------------------------------------------------------------------------
// Proofs
// ---------------------------------------------------------------------------

describe.skipIf(!hasDatabase)(
  "email live events integration (real Postgres + fake IMAP, stage S10)",
  () => {
    it(
      "live delivery: the engine's full event sequence reaches the subscriber in run order — new-mail tracked with message ids, sync events untracked",
      async () => {
        resetMessages(3);
        const sub = await subscribe(employeeCtx(alice));
        await waitForSubscribers(1);

        // The REAL mutation → the REAL engine → the onEvent seam →
        // the registry → this stream. No event exists except through
        // the engine's emits.
        const outcome = await employeeCaller(alice).sync({
          credentialId: aliceCredentialId,
          mailbox: "INBOX",
        });
        expect(outcome.ok).toBe(true);
        expect(outcome.newMessages).toBe(3);

        const done = await waitFor("sync-done", () =>
          sub.events.find((e) => e.type === "sync-done"),
        );
        // One chunk of 3 (< SYNC_CHUNK_SIZE 25): the engine emits
        // sync-start, the per-message new-mails, the chunk progress,
        // then sync-done — delivery preserves that order (the hub's
        // serialization decision).
        expect(sub.events.map((e) => e.type)).toEqual([
          "sync-start",
          "new-mail",
          "new-mail",
          "new-mail",
          "progress",
          "sync-done",
        ]);
        expect(done).toMatchObject({
          type: "sync-done",
          credentialId: aliceCredentialId,
          mailbox: "INBOX",
          newMessages: 3,
          lastUid: 3,
        });

        // Tracked ids: every new-mail carries the stored message id as
        // its SSE id (the Last-Event-ID resume cursor).
        for (const uid of [1, 2, 3]) {
          const event = newMailOfUid(sub, uid);
          expect(event).toMatchObject({
            type: "new-mail",
            credentialId: aliceCredentialId,
            mailbox: "INBOX",
            uid,
          });
          expect(event?.id).toBe(String(await messageIdOf(ALICE_IMAP_USER, "INBOX", uid)));
        }

        // The sync classes ride UNTRACKED (no SSE id — the §6.2
        // doctrine: lists eventually consistent; exactness is for mail).
        for (const event of sub.events) {
          if (event.type !== "new-mail") {
            expect(event.id).toBeUndefined();
          }
        }
        const progress = sub.events.find((e) => e.type === "progress");
        expect(progress).toMatchObject({ processed: 3, total: 3 });

        await sub.stop();
      },
      60_000,
    );

    it(
      "scope + assignment filtering: scoped subscriptions see only their credential; unscoped see only assigned ones",
      async () => {
        resetMessages(3);
        // bob is assigned to BOTH credentials but scopes his
        // subscription to B — only the scope filter can keep A's
        // events away from him.
        const bobSub = await subscribe(employeeCtx(bob), {
          credentialId: bobCredentialId,
        });
        const aliceSub = await subscribe(employeeCtx(alice));
        const daveSub = await subscribe(employeeCtx(dave));
        await waitForSubscribers(3);

        // alice syncs A/Sent (her own mailbox-isolated state).
        const aOutcome = await employeeCaller(alice).sync({
          credentialId: aliceCredentialId,
          mailbox: "Sent",
        });
        expect(aOutcome.newMessages).toBe(3);
        await waitFor("alice's 3 new-mails", () =>
          newMails(aliceSub).length === 3 ? aliceSub : undefined,
        );

        // bob syncs B/Sent (his credential, fresh state → all 3).
        const bOutcome = await employeeCaller(bob).sync({
          credentialId: bobCredentialId,
          mailbox: "Sent",
        });
        expect(bOutcome.newMessages).toBe(3);
        await waitFor("bob's 3 new-mails", () =>
          newMails(bobSub).length === 3 ? bobSub : undefined,
        );
        await gracePeriod(300);

        // alice: only A's events (her own sync — new-mail AND the sync
        // classes for credential A), nothing from B (she is not
        // assigned to B: the publish-time assignment filter).
        expect(newMails(aliceSub)).toHaveLength(3);
        expect(
          aliceSub.events.every(
            (e) => e.credentialId === aliceCredentialId,
          ),
        ).toBe(true);

        // bob: only B's events — his scoped subscription DOES see B's
        // sync classes (the per-credential sync indicator needs them),
        // but A's sync reached him through no path (scope filter; he
        // IS assigned to A).
        expect(newMails(bobSub)).toHaveLength(3);
        expect(
          bobSub.events.every((e) => e.credentialId === bobCredentialId),
        ).toBe(true);
        expect(
          bobSub.events.map((e) => e.type).sort(),
        ).toEqual(
          ["new-mail", "new-mail", "new-mail", "progress", "sync-done", "sync-start"].sort(),
        );

        // dave: assigned to nothing — zero events of any class.
        expect(daveSub.events).toHaveLength(0);

        await aliceSub.stop();
        await bobSub.stop();
        await daveSub.stop();
      },
      60_000,
    );

    it(
      "resume: Last-Event-ID replays exactly the missed new-mail (ascending, tracked, no drafts), then goes live; a non-numeric id skips replay",
      async () => {
        // Phase 1 — alice is connected and sees two messages.
        resetMessages(2);
        const sub = await subscribe(employeeCtx(alice));
        await waitForSubscribers(1);
        const first = await employeeCaller(alice).sync({
          credentialId: aliceCredentialId,
          mailbox: "Archive",
        });
        expect(first.newMessages).toBe(2);
        await waitFor("phase-1 new-mail", () =>
          newMails(sub).length === 2 ? sub : undefined,
        );
        const m1 = await messageIdOf(ALICE_IMAP_USER, "Archive", 1);
        const m2 = await messageIdOf(ALICE_IMAP_USER, "Archive", 2);
        // Disconnect (simulated: signal abort → finally → unregister).
        await sub.stop();

        // Phase 2 — mail arrives while alice is away, plus a DRAFT row
        // (a non-sync insert: it must never replay — replay scope =
        // live scope, the recorded decision).
        addMessage(3);
        addMessage(4);
        const away = await employeeCaller(alice).sync({
          credentialId: aliceCredentialId,
          mailbox: "Archive",
        });
        expect(away.newMessages).toBe(2);
        const m3 = await messageIdOf(ALICE_IMAP_USER, "Archive", 3);
        const m4 = await messageIdOf(ALICE_IMAP_USER, "Archive", 4);
        await getDb()
          .insert(email_messages)
          .values({
            clientUser: ALICE_IMAP_USER,
            mailbox: "Drafts",
            subject: "S10E draft — must not replay",
            messageUid: null,
          })
          .returning();

        // Phase 3 — resume from the last seen id.
        const resumed = await subscribe(employeeCtx(alice), {
          lastEventId: String(m2),
        });
        await waitForSubscribers(1);
        await waitFor("replay of m3", () => newMailOfUid(resumed, 3));
        await waitFor("replay of m4", () => newMailOfUid(resumed, 4));
        // Exactly the missed mail — ascending, tracked ids intact,
        // nothing older, no draft row.
        expect(newMails(resumed).map((e) => e.uid)).toEqual([3, 4]);
        expect(newMails(resumed).map((e) => e.id)).toEqual([
          String(m3),
          String(m4),
        ]);

        // The stream is live again after the replay.
        addMessage(5);
        const live = await employeeCaller(alice).sync({
          credentialId: aliceCredentialId,
          mailbox: "Archive",
        });
        expect(live.newMessages).toBe(1);
        await waitFor("post-resume live new-mail", () =>
          newMailOfUid(resumed, 5),
        );
        expect(newMails(resumed).map((e) => e.uid)).toEqual([3, 4, 5]);
        await resumed.stop();

        // Phase 4 — a non-numeric lastEventId skips the replay but
        // keeps the stream valid (the resolver guard — no crash).
        const weird = await subscribe(employeeCtx(alice), {
          lastEventId: "not-a-number",
        });
        await waitForSubscribers(1);
        addMessage(6);
        const weirdSync = await employeeCaller(alice).sync({
          credentialId: aliceCredentialId,
          mailbox: "Archive",
        });
        expect(weirdSync.newMessages).toBe(1);
        await waitFor("weird-id live new-mail", () => newMailOfUid(weird, 6));
        // No replay leaked in: only the one live event.
        expect(newMails(weird).map((e) => e.uid)).toEqual([6]);
        await weird.stop();
      },
      90_000,
    );

    it(
      "authz: sessionless + normal-role denied (FORBIDDEN); foreign credential scope NOT_FOUND; non-owners receive nothing live and nothing on replay",
      async () => {
        // Sessionless: the app's convention — employeeProcedure denies.
        await expectDenied(
          () => sessionlessCaller().events.subscribe({}),
          "FORBIDDEN",
        );
        // carol is "normal" (and assigned to A): the role gate denies
        // before anything else.
        await expectDenied(
          () => employeeCaller(carol, "normal").events.subscribe({}),
          "FORBIDDEN",
        );
        // dave holds no assignments: a scoped subscription to anyone's
        // credential is NOT_FOUND — and an unknown id is
        // indistinguishable from a foreign one (existence hiding).
        await expectDenied(
          () =>
            employeeCaller(dave).events.subscribe({
              credentialId: aliceCredentialId,
            }),
          "NOT_FOUND",
        );
        await expectDenied(
          () =>
            employeeCaller(dave).events.subscribe({ credentialId: 999_999 }),
          "NOT_FOUND",
        );

        // The non-owner firehose filter: dave (employee, unassigned)
        // subscribes fine — with a resume cursor low enough that ANY
        // replayed mail would surface — and stays silent through a
        // live sync of alice's credential.
        const daveSub = await subscribe(employeeCtx(dave), {
          lastEventId: "1",
        });
        await waitForSubscribers(1);
        // bob is assigned to A: his positive control proves dave's
        // silence is the filter, not a dead hub.
        const bobSub = await subscribe(employeeCtx(bob));
        await waitForSubscribers(2);

        resetMessages(3);
        addMessage(7);
        const outcome = await employeeCaller(alice).sync({
          credentialId: aliceCredentialId,
          mailbox: "Work",
        });
        expect(outcome.newMessages).toBe(4);
        await waitFor("bob's new-mail", () =>
          newMailOfUid(bobSub, 7),
        );
        await gracePeriod(300);

        // dave: no replay (his credentials hold no mail) and no live
        // events (he is not assigned to A) — an empty stream.
        expect(daveSub.events).toHaveLength(0);

        // bob (assigned to A): the uid-7 event, tracked.
        const bobEvent = newMailOfUid(bobSub, 7);
        expect(bobEvent?.id).toBe(
          String(await messageIdOf(ALICE_IMAP_USER, "Work", 7)),
        );

        await bobSub.stop();
        await daveSub.stop();
      },
      60_000,
    );
  },
);