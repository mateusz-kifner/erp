// Integration tests for the stage-B live transport against a REAL
// Postgres — docs/step4-ws-design.md §8 stage B proofs, in-process:
//
//  1. live exchange between two subscribers (send → received over the
//     hub, tracked() envelopes with SSE ids),
//  2. conversation fan-out events (incl. a participant who subscribed
//     BEFORE the conversation existed — fresh participant lookups),
//  3. presence: snapshot on connect + online/offline transitions to
//     contacts only,
//  4. resume-after-disconnect: lastEventId replay from the DB, exact
//     and ascending, then live continuation,
//  5. authorization: sessionless / normal-role subscribers denied;
//     non-member subscribers receive nothing (firehose filter),
//  6. rate limiting: burst 10 then TOO_MANY_REQUESTS (§5.5).
//
// The wire-level proofs (real SSE frames over /api/trpc, dev-server
// restart resume, curl two-client exchange) live in
// /home/tyfon/ERP_ARTIFACTS/step4-stage-b-report.md.
//
// GATED: every test skips unless CHAT_TEST_DATABASE_URL points at a
// MIGRATED throwaway database, so the offline battery (`pnpm test` from
// the repo root) never touches a database. Same driver as
// router.integration.test.ts (stage A):
//
//   docker run -d --name chat-stage-b-test \
//     -e POSTGRES_PASSWORD=postgres -p 55433:5432 docker.io/library/postgres:16-alpine
//   docker exec chat-stage-b-test psql -U postgres -c 'CREATE DATABASE chat_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55433/chat_test pnpm db:migrate
//   CHAT_TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55433/chat_test \
//     pnpm --filter @bluevoid/chat test
//   docker rm -f chat-stage-b-test
//
// The router under test is the exact `chatRouter` object the app's root
// router mounts (apps/web has no test runner — recorded: adding one is
// not step-4 scope). Tests within the file run sequentially and share
// seeded users; the rate-limiter singleton is reset per test so the
// burst proofs never throttle the live-exchange proofs.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { isTrackedEnvelope } from "@trpc/server";
import { inArray } from "drizzle-orm";
import { closeDb, getDb } from "@bluevoid/db";
import { users } from "@bluevoid/user/schema";

import { chatRouter } from "./router";
import { sendRateLimiter } from "./limiter";
import type { ChatEvent } from "./registry";
import {
  chatConversations,
  chatConversationParticipants,
  chatMessages,
} from "./schema";

const TEST_DATABASE_URL = process.env.CHAT_TEST_DATABASE_URL;

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `chat-live-alice-${RUN}`;
const bob = `chat-live-bob-${RUN}`;
const carol = `chat-live-carol-${RUN}`; // employee, NOT a member — filter proof
const dave = `chat-live-dave-${RUN}`; // normal role — role-gate denial

const USER_IDS = [alice, bob, carol, dave];
const createdConversationIds: number[] = [];

type Caller = ReturnType<typeof chatRouter.createCaller>;

/** Context for a seeded user — the shape employeeProcedure reads. */
const employeeCtx = (userId: string, role = "employee") => ({
  session: { user: { id: userId, role } },
});

const employeeCaller = (userId: string, role = "employee"): Caller =>
  chatRouter.createCaller(employeeCtx(userId, role));

const sessionlessCaller = (): Caller =>
  chatRouter.createCaller({ session: null });

// ---------------------------------------------------------------------------
// Subscription harness
// ---------------------------------------------------------------------------

/** A firehose event as it surfaces through createCaller: tracked
 *  message envelopes unwrapped, with the SSE id preserved for asserts. */
type UnwrappedEvent = ChatEvent & { id?: string };

function unwrap(raw: unknown): UnwrappedEvent {
  if (isTrackedEnvelope(raw)) {
    const [id, data] = raw;
    return { ...(data as ChatEvent), id };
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
 * resolves. The generator body (and with it the hub registration)
 * runs on the first pull, so callers must `await firstEvent(sub)`
 * before triggering sends: registration is then provably done.
 *
 * Disconnect simulation mirrors the wire: the caller's signal aborts
 * (the real transport combines req.signal with the SSE producer's
 * abort — verified in the pinned @trpc/server dist: resolveResponse
 * passes `combinedAbort.signal` into every procedure call) → the
 * resolver's onAbort closes the queue → the generator completes →
 * finally unregisters. Two harness traps this encodes:
 *  - the signal option is the SECOND argument of createCaller(ctx,
 *    opts); as a second argument of the procedure call it would land
 *    in args[1], where createCallerFactory ignores it;
 *  - a bare `gen.return()` deadlocks: the generator is parked on the
 *    queue's pending next(), and a return request can only run once
 *    that await settles.
 */
async function subscribe(
  ctx: ReturnType<typeof employeeCtx>,
  lastEventId?: string,
): Promise<Subscription> {
  const events: UnwrappedEvent[] = [];
  const abort = new AbortController();
  const caller = chatRouter.createCaller(ctx, { signal: abort.signal });
  const gen = (await caller.events.subscribe(
    lastEventId ? { lastEventId } : {},
  )) as AsyncGenerator<unknown>;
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

const firstEvent = (sub: Subscription) =>
  waitFor("first firehose event", () => sub.events[0]);

const messageEvent = (sub: Subscription, body: string) =>
  waitFor(`message event ${JSON.stringify(body)}`, () =>
    sub.events.find((e) => e.type === "message" && e.message.body === body),
  );

const isMessage = (
  e: UnwrappedEvent,
): e is Extract<ChatEvent, { type: "message" }> & { id?: string } =>
  e.type === "message";

const isPresenceUpdate = (
  e: UnwrappedEvent,
): e is Extract<ChatEvent, { type: "presence"; kind: "update" }> =>
  e.type === "presence" && e.kind === "update";

const gracePeriod = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

beforeAll(async () => {
  if (!TEST_DATABASE_URL) return;
  // getDb() is lazy and caches on first call — point it at the test
  // database before any procedure runs.
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  const db = getDb();
  await db.insert(users).values([
    {
      id: alice,
      name: "Live Alice",
      email: `${alice}@example.com`,
      role: "employee",
    },
    {
      id: bob,
      name: "Live Bob",
      email: `${bob}@example.com`,
      role: "employee",
    },
    {
      id: carol,
      name: "Live Carol",
      email: `${carol}@example.com`,
      role: "employee",
    },
    {
      id: dave,
      name: "Live Dave",
      email: `${dave}@example.com`,
      role: "normal",
    },
  ]);
});

beforeEach(() => {
  if (!TEST_DATABASE_URL) return;
  // The limiter singleton is shared across this file's tests — start
  // each test with full bursts so live-exchange proofs are never
  // throttled by earlier tests' sends.
  sendRateLimiter.reset();
});

afterAll(async () => {
  if (!TEST_DATABASE_URL) return;
  const db = getDb();
  // Chat data first (FK restrict: participants/messages reference users),
  // then the seeded users.
  if (createdConversationIds.length > 0) {
    await db
      .delete(chatMessages)
      .where(inArray(chatMessages.conversationId, createdConversationIds));
    await db
      .delete(chatConversationParticipants)
      .where(
        inArray(
          chatConversationParticipants.conversationId,
          createdConversationIds,
        ),
      );
    await db
      .delete(chatConversations)
      .where(inArray(chatConversations.id, createdConversationIds));
  }
  await db
    .delete(chatConversationParticipants)
    .where(inArray(chatConversationParticipants.userId, USER_IDS));
  await db.delete(users).where(inArray(users.id, USER_IDS));
  await closeDb();
});

// ---------------------------------------------------------------------------
// Proofs
// ---------------------------------------------------------------------------

describe.skipIf(!TEST_DATABASE_URL)(
  "chat live transport integration (real Postgres, stage B)",
  () => {
    it(
      "two subscribers exchange messages live, with tracked() ids on message events",
      async () => {
        const dm = await employeeCaller(alice).conversations.createDm({
          userId: bob,
        });
        createdConversationIds.push(dm.id);

        const aliceSub = await subscribe(employeeCtx(alice));
        const bobSub = await subscribe(employeeCtx(bob));
        await firstEvent(aliceSub);
        await firstEvent(bobSub);

        // alice → bob
        const sent = await employeeCaller(alice).messages.send({
          conversationId: dm.id,
          body: "live one",
        });
        const atBob = await messageEvent(bobSub, "live one");
        expect(atBob).toMatchObject({
          type: "message",
          conversationId: dm.id,
          message: { id: sent.id, senderId: alice },
        });
        // The SSE id rides the tracked envelope (resume cursor).
        expect(atBob.id).toBe(String(sent.id));

        // The sender receives her own echo too (§2.4: fan-out to ALL
        // participants including the sender; clients dedupe by id).
        const atAlice = await messageEvent(aliceSub, "live one");
        expect(atAlice.id).toBe(String(sent.id));

        // bob → alice (the exchange is bidirectional)
        const reply = await employeeCaller(bob).messages.send({
          conversationId: dm.id,
          body: "live two",
        });
        const replyAtAlice = await messageEvent(aliceSub, "live two");
        expect(replyAtAlice).toMatchObject({
          message: { id: reply.id, senderId: bob },
        });

        await aliceSub.stop();
        await bobSub.stop();
      },
      20_000,
    );

    it(
      "conversation events fan out to participants — including one who subscribed BEFORE the conversation existed; non-members get nothing",
      async () => {
        // carol subscribes first — she is in NO conversation yet. The
        // hub must still reach her on creation (fresh participant
        // lookups at publish time — registry.ts recorded decision).
        const carolSub = await subscribe(employeeCtx(carol));
        await firstEvent(carolSub);

        const dm = await employeeCaller(alice).conversations.createDm({
          userId: carol,
        });
        createdConversationIds.push(dm.id);

        const dmEvent = await waitFor("dm conversation event", () =>
          carolSub.events.find(
            (e) =>
              e.type === "conversation" && e.conversation.id === dm.id,
          ),
        );
        expect(dmEvent).toMatchObject({ type: "conversation" });
        // Conversation events ride untracked (§4: lists eventually
        // consistent; exactness is for messages).
        expect(dmEvent.id).toBeUndefined();

        // Group creation: bob subscribes AFTER the group exists — no
        // retrospective event (recorded: lists heal via invalidation,
        // §4), but the conversation is in his list query immediately.
        const group = await employeeCaller(alice).conversations.createGroup({
          title: "Live Group",
          userIds: [bob],
        });
        createdConversationIds.push(group.id);
        const bobSub = await subscribe(employeeCtx(bob));
        await firstEvent(bobSub);
        const list = await employeeCaller(bob).conversations.list();
        expect(list.map((c) => c.id)).toContain(group.id);
        expect(
          bobSub.events.filter((e) => e.type === "conversation"),
        ).toHaveLength(0);

        // A message in the group reaches the live group member (bob,
        // the sender — his own echo) and NOT carol (subscriber, but no
        // group membership).
        await employeeCaller(bob).messages.send({
          conversationId: group.id,
          body: "group hello",
        });
        await messageEvent(bobSub, "group hello");
        await gracePeriod(300);
        expect(carolSub.events.filter(isMessage)).toHaveLength(0);

        await carolSub.stop();
        await bobSub.stop();
      },
      20_000,
    );

    it(
      "presence: snapshot on connect, online/offline transitions to contacts only",
      async () => {
        const dm = await employeeCaller(alice).conversations.createDm({
          userId: bob,
        });
        createdConversationIds.push(dm.id);

        // alice subscribes first: bob is offline → empty snapshot.
        const aliceSub = await subscribe(employeeCtx(alice));
        const aliceSnapshot = await firstEvent(aliceSub);
        expect(aliceSnapshot).toEqual({
          type: "presence",
          kind: "snapshot",
          onlineUserIds: [],
        });

        // bob connects → alice (his contact) sees him come online.
        const bobSub = await subscribe(employeeCtx(bob));
        await firstEvent(bobSub);
        const online = await waitFor("bob online transition", () =>
          aliceSub.events.find(
            (e) =>
              e.type === "presence" &&
              e.kind === "update" &&
              e.userId === bob &&
              e.online,
          ),
        );
        expect(online).toMatchObject({
          type: "presence",
          kind: "update",
          online: true,
        });

        // A reconnecting subscriber gets a fresh snapshot carrying the
        // online contact (§4: the snapshot is re-emitted on every
        // (re)subscribe — this is the self-heal).
        const reconnect = await subscribe(employeeCtx(alice));
        const reconnectSnapshot = await firstEvent(reconnect);
        expect(reconnectSnapshot).toEqual({
          type: "presence",
          kind: "snapshot",
          onlineUserIds: [bob],
        });

        // bob disconnects → alice sees him go offline.
        await bobSub.stop();
        const offline = await waitFor("bob offline transition", () =>
          aliceSub.events.find(
            (e) =>
              e.type === "presence" &&
              e.kind === "update" &&
              e.userId === bob &&
              !e.online,
          ),
        );
        expect(offline).toMatchObject({ online: false });

        await aliceSub.stop();
        await reconnect.stop();
      },
      20_000,
    );

    it(
      "resume-after-disconnect: lastEventId replays exactly the missed messages, ascending, then goes live",
      async () => {
        const dm = await employeeCaller(alice).conversations.createDm({
          userId: bob,
        });
        createdConversationIds.push(dm.id);

        // Baseline: alice is connected and sees m1.
        const aliceSub = await subscribe(employeeCtx(alice));
        await firstEvent(aliceSub);
        const m1 = await employeeCaller(alice).messages.send({
          conversationId: dm.id,
          body: "before disconnect",
        });
        await messageEvent(aliceSub, "before disconnect");

        // Disconnect (simulated: generator return → finally → unregister).
        await aliceSub.stop();

        // Messages sent while alice is away.
        const m2 = await employeeCaller(bob).messages.send({
          conversationId: dm.id,
          body: "missed one",
        });
        const m3 = await employeeCaller(bob).messages.send({
          conversationId: dm.id,
          body: "missed two",
        });
        const m4 = await employeeCaller(bob).messages.send({
          conversationId: dm.id,
          body: "missed three",
        });

        // Resume with the last seen id.
        const resumed = await subscribe(employeeCtx(alice), String(m1.id));
        const snapshot = await firstEvent(resumed);
        expect(snapshot).toMatchObject({
          type: "presence",
          kind: "snapshot",
        });

        // The replay: exactly m2, m3, m4 — ascending, tracked ids intact.
        await waitFor("replay of m2", () =>
          resumed.events.find((e) => isMessage(e) && e.message.id === m2.id),
        );
        await waitFor("replay of m3", () =>
          resumed.events.find((e) => isMessage(e) && e.message.id === m3.id),
        );
        await waitFor("replay of m4", () =>
          resumed.events.find((e) => isMessage(e) && e.message.id === m4.id),
        );
        const replayed = resumed.events.filter(isMessage);
        expect(replayed.map((e) => e.message.id)).toEqual([
          m2.id,
          m3.id,
          m4.id,
        ]);
        expect(replayed.map((e) => e.id)).toEqual([
          String(m2.id),
          String(m3.id),
          String(m4.id),
        ]);
        // Nothing older leaks in.
        expect(replayed.some((e) => e.message.id === m1.id)).toBe(false);

        // And the stream is live again after the replay.
        await employeeCaller(bob).messages.send({
          conversationId: dm.id,
          body: "after resume",
        });
        await messageEvent(resumed, "after resume");

        // A non-numeric lastEventId skips the replay but keeps the
        // stream valid (resolver guard — no crash, no PARSE_ERROR).
        const weird = await subscribe(employeeCtx(alice), "not-a-number");
        await firstEvent(weird);
        await employeeCaller(bob).messages.send({
          conversationId: dm.id,
          body: "weird id live",
        });
        await messageEvent(weird, "weird id live");

        await resumed.stop();
        await weird.stop();
      },
      30_000,
    );

    it(
      "denies sessionless and normal-role subscribers; non-member subscribers receive nothing",
      async () => {
        const dm = await employeeCaller(alice).conversations.createDm({
          userId: bob,
        });
        createdConversationIds.push(dm.id);

        // Sessionless: the app's convention — employeeProcedure denies.
        await expectForbidden(sessionlessCaller().events.subscribe({}));

        // dave is "normal": the role gate denies before anything else.
        await expectForbidden(
          employeeCaller(dave, "normal").events.subscribe({}),
        );

        // carol is an employee who shares NO conversation with bob:
        // she subscribes fine, but the firehose filter keeps her out
        // of the alice↔bob messages (design §5.3). Note she DOES
        // share a DM with alice (created earlier in this file), so
        // alice's presence transitions are legitimately visible to
        // her — bob's are not (bob is not a contact).
        const carolSub = await subscribe(employeeCtx(carol));
        const carolSnapshot = await firstEvent(carolSub);
        expect(carolSnapshot).toMatchObject({
          type: "presence",
          kind: "snapshot",
          onlineUserIds: [],
        });

        const aliceSub = await subscribe(employeeCtx(alice));
        await firstEvent(aliceSub);
        await employeeCaller(alice).messages.send({
          conversationId: dm.id,
          body: "private",
        });
        // alice receives it ...
        await messageEvent(aliceSub, "private");
        // ... and after a grace period carol has seen NO message from
        // their DM and NO presence about anyone outside her contacts.
        await gracePeriod(300);
        expect(carolSub.events.filter(isMessage)).toHaveLength(0);
        const presenceUpdates = carolSub.events.filter(isPresenceUpdate);
        expect(presenceUpdates.every((e) => e.userId === alice)).toBe(
          true,
        );

        await aliceSub.stop();
        await carolSub.stop();
      },
      20_000,
    );

    it(
      "rate limiting: burst 10 then TOO_MANY_REQUESTS (design §5.5)",
      async () => {
        // A FRESH group, not the pair DM: createDm dedupes per pair,
        // so the DM is shared with earlier tests in this file (and its
        // row count accumulated). A group is a new conversation every
        // time — exactly the burst's messages live in it.
        const group = await employeeCaller(alice).conversations.createGroup({
          title: `Burst Group ${RUN}`,
          userIds: [bob],
        });
        createdConversationIds.push(group.id);

        // beforeEach reset the singleton: the burst starts full.
        for (let i = 0; i < 10; i++) {
          const sent = await employeeCaller(bob).messages.send({
            conversationId: group.id,
            body: `burst ${i}`,
          });
          expect(sent.id).toBeTypeOf("number");
        }
        // The 11th send inside the burst window is denied.
        await expect(
          employeeCaller(bob).messages.send({
            conversationId: group.id,
            body: "one too many",
          }),
        ).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });

        // The denial cost no row: exactly the 10 burst messages exist.
        const rows = await getDb().query.chatMessages.findMany({
          where: inArray(chatMessages.conversationId, [group.id]),
        });
        expect(rows).toHaveLength(10);

        // alice (untouched bucket) can still send into the same group.
        const aliceSend = await employeeCaller(alice).messages.send({
          conversationId: group.id,
          body: "not throttled",
        });
        expect(aliceSend.id).toBeTypeOf("number");
      },
      20_000,
    );
  },
);

/**
 * Subscription denial surfaces as a rejected caller promise (verified
 * against the pinned tRPC dist: createCaller awaits the procedure call,
 * and the middleware throws before a generator exists) — but accept an
 * erroring iterable too, and assert the code either way.
 */
async function expectForbidden(result: unknown): Promise<void> {
  try {
    const value = await Promise.resolve(result);
    if (
      value !== null &&
      typeof value === "object" &&
      Symbol.asyncIterator in value
    ) {
      for await (const chunk of value as AsyncIterable<unknown>) {
        void chunk;
      }
    }
    expect.unreachable("expected a FORBIDDEN denial");
  } catch (error) {
    expect(error).toMatchObject({ code: "FORBIDDEN" });
  }
}
