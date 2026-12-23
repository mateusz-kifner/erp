// Integration tests for the chat router against a REAL Postgres — the
// step 4 stage A functional proof: chat CRUD, DM dedupe via dmKey,
// participants, messages round-tripping through the router, and the
// authorization denials (non-member, sessionless, normal role), plus
// persistence behavior (the partial unique index, committed rows).
//
// GATED: every test skips unless CHAT_TEST_DATABASE_URL points at a
// MIGRATED throwaway database, so the offline battery (`pnpm test` from
// the repo root) never touches a database.
//
// Driver used for the stage-A proof (see
// /home/tyfon/ERP_ARTIFACTS/step4-stage-a-report.md):
//
//   docker run -d --name chat-stage-a-test \
//     -e POSTGRES_PASSWORD=postgres -p 55432:5432 docker.io/library/postgres:16-alpine
//   docker exec chat-stage-a-test psql -U postgres -c 'CREATE DATABASE chat_test'
//   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/chat_test pnpm db:migrate
//   CHAT_TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/chat_test \
//     pnpm --filter @bluevoid/chat test
//   docker rm -f chat-stage-a-test
//
// The router under test is the exact `chatRouter` object the app's root
// router mounts (apps/web/src/server/router.ts mounts it as `chat`);
// apps/web has no test runner (recorded: adding one is not step-4
// scope), so the proof runs here against the feature's own export.
//
// Tests within the file run sequentially and share seeded users; the
// conversations.list test relies on the dedupe test having run (it
// asserts scoping against the alice↔bob DM created there).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "@bluevoid/db";
import { users } from "@bluevoid/user/schema";

import { chatRouter } from "./router";
import {
  chatConversations,
  chatConversationParticipants,
  chatMessages,
} from "./schema";

const TEST_DATABASE_URL = process.env.CHAT_TEST_DATABASE_URL;

// Unique per run so repeated runs against one database never collide.
const RUN = `${Date.now()}`;
const alice = `chat-test-alice-${RUN}`;
const bob = `chat-test-bob-${RUN}`;
const carol = `chat-test-carol-${RUN}`; // normal role — role-gate denial
const dave = `chat-test-dave-${RUN}`; // employee — membership denial
const erin = `chat-test-erin-${RUN}`; // fresh actor — list-scoping proof

const USER_IDS = [alice, bob, carol, dave, erin];
const createdConversationIds: number[] = [];

// Set by the dedupe test; the list test asserts against it.
let aliceBobDmId = 0;

type Caller = ReturnType<typeof chatRouter.createCaller>;

const employeeCaller = (userId: string, role = "employee"): Caller =>
  chatRouter.createCaller({ session: { user: { id: userId, role } } });

const sessionlessCaller = (): Caller =>
  chatRouter.createCaller({ session: null });

beforeAll(async () => {
  if (!TEST_DATABASE_URL) return;
  // getDb() is lazy and caches on first call — point it at the test
  // database before any procedure runs.
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  const db = getDb();
  await db.insert(users).values([
    { id: alice, name: "Alice Test", email: `${alice}@example.com`, role: "employee" },
    { id: bob, name: "Bob Test", email: `${bob}@example.com`, role: "employee" },
    { id: carol, name: "Carol Test", email: `${carol}@example.com`, role: "normal" },
    { id: dave, name: "Dave Test", email: `${dave}@example.com`, role: "employee" },
    { id: erin, name: "Erin Test", email: `${erin}@example.com`, role: "employee" },
  ]);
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

describe.skipIf(!TEST_DATABASE_URL)(
  "chat router integration (real Postgres)",
  () => {
    it("createDm creates the conversation with a deterministic dmKey and both participants", async () => {
      const dm = await employeeCaller(alice).conversations.createDm({
        userId: bob,
      });
      createdConversationIds.push(dm.id);

      expect(dm.kind).toBe("dm");
      expect(dm.title).toBeNull();
      expect(dm.dmKey).toBe([alice, bob].sort().join(":"));

      const participants = await getDb().query.chatConversationParticipants.findMany(
        {
          where: eq(chatConversationParticipants.conversationId, dm.id),
        },
      );
      expect(participants.map((p) => p.userId).sort()).toEqual(
        [alice, bob].sort(),
      );
    });

    it("createDm dedupes per pair — the reverse direction finds the same conversation", async () => {
      // Fresh pair so the assertion does not depend on earlier tests.
      const dm = await employeeCaller(alice).conversations.createDm({
        userId: dave,
      });
      createdConversationIds.push(dm.id);

      const reversed = await employeeCaller(dave).conversations.createDm({
        userId: alice,
      });
      expect(reversed.id).toBe(dm.id);

      // Exactly one conversation row exists for the pair (the literal
      // expected key doubles as the dmKey assertion).
      const expectedDmKey = [alice, dave].sort().join(":");
      expect(dm.dmKey).toBe(expectedDmKey);
      const rows = await getDb().query.chatConversations.findMany({
        where: and(
          eq(chatConversations.kind, "dm"),
          eq(chatConversations.dmKey, expectedDmKey),
        ),
      });
      expect(rows).toHaveLength(1);

      // Remembered for the list-scoping assertion below.
      const aliceBob = await employeeCaller(alice).conversations.createDm({
        userId: bob,
      });
      aliceBobDmId = aliceBob.id;
      if (!createdConversationIds.includes(aliceBobDmId)) {
        createdConversationIds.push(aliceBobDmId);
      }
    });

    it("createDm rejects self-DMs and unknown users", async () => {
      await expect(
        employeeCaller(alice).conversations.createDm({ userId: alice }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      await expect(
        employeeCaller(alice).conversations.createDm({
          userId: `chat-test-ghost-${RUN}`,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("createGroup adds creator + deduped members; denies unknown members and empty rosters", async () => {
      const group = await employeeCaller(alice).conversations.createGroup({
        title: "  Launch Team  ",
        // bob twice on purpose — the resolver dedupes.
        userIds: [bob, dave, bob],
      });
      createdConversationIds.push(group.id);

      expect(group.kind).toBe("group");
      expect(group.title).toBe("Launch Team");
      expect(group.dmKey).toBeNull();

      const participants = await getDb().query.chatConversationParticipants.findMany(
        {
          where: eq(chatConversationParticipants.conversationId, group.id),
        },
      );
      expect(participants.map((p) => p.userId).sort()).toEqual(
        [alice, bob, dave].sort(),
      );

      await expect(
        employeeCaller(alice).conversations.createGroup({
          title: "x",
          userIds: [`chat-test-ghost-${RUN}`],
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        employeeCaller(alice).conversations.createGroup({
          title: "x",
          userIds: [alice],
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    });

    it("messages round-trip: send persists (trimmed), list paginates ascending via the beforeId cursor", async () => {
      const dm = await employeeCaller(alice).conversations.createDm({
        userId: bob,
      });
      createdConversationIds.push(dm.id);
      const aliceCaller = employeeCaller(alice);
      const bobCaller = employeeCaller(bob);

      const sentIds: number[] = [];
      for (let i = 1; i <= 5; i++) {
        const sender = i % 2 === 1 ? aliceCaller : bobCaller;
        const message = await sender.messages.send({
          conversationId: dm.id,
          body: `  message ${i}  `,
        });
        expect(message.body).toBe(`message ${i}`); // trimmed at the boundary
        expect(message.senderId).toBe(i % 2 === 1 ? alice : bob);
        expect(message.conversationId).toBe(dm.id);
        sentIds.push(message.id);
      }

      // Page 1 (newest-first probe, limit 2): [m4, m5] ascending, hasMore.
      const page1 = await aliceCaller.messages.list({
        conversationId: dm.id,
        limit: 2,
      });
      expect(page1.messages.map((m) => m.id)).toEqual(sentIds.slice(3, 5));
      expect(page1.hasMore).toBe(true);

      // Middle page via the cursor: before m4 → [m2, m3], hasMore.
      const beforeMiddle = sentIds[3];
      expect(beforeMiddle).toBeTypeOf("number");
      const page2 = await bobCaller.messages.list({
        conversationId: dm.id,
        beforeId: beforeMiddle,
        limit: 2,
      });
      expect(page2.messages.map((m) => m.id)).toEqual(sentIds.slice(1, 3));
      expect(page2.hasMore).toBe(true);

      // Last page: before m2 → [m1], no more.
      const beforeLast = sentIds[1];
      expect(beforeLast).toBeTypeOf("number");
      const page3 = await aliceCaller.messages.list({
        conversationId: dm.id,
        beforeId: beforeLast,
        limit: 2,
      });
      expect(page3.messages.map((m) => m.id)).toEqual(sentIds.slice(0, 1));
      expect(page3.hasMore).toBe(false);

      // Persistence: the rows are committed in the table.
      const persisted = await getDb().query.chatMessages.findMany({
        where: eq(chatMessages.conversationId, dm.id),
      });
      expect(persisted).toHaveLength(5);
      expect(
        persisted.every((m) => m.senderId === alice || m.senderId === bob),
      ).toBe(true);
    });

    it("denies non-members and sessionless callers (FORBIDDEN) and normal-role users (employee gate)", async () => {
      const dm = await employeeCaller(alice).conversations.createDm({
        userId: bob,
      });
      createdConversationIds.push(dm.id);

      // dave is an employee but NOT a participant.
      const daveCaller = employeeCaller(dave);
      await expect(
        daveCaller.messages.send({ conversationId: dm.id, body: "hi" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        daveCaller.messages.list({ conversationId: dm.id }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      // A nonexistent conversation is indistinguishable from
      // non-membership (no existence oracle).
      await expect(
        daveCaller.messages.list({ conversationId: 999_999 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });

      // Sessionless: the app's convention — employeeProcedure denies.
      const noSession = sessionlessCaller();
      await expect(
        noSession.messages.list({ conversationId: dm.id }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(noSession.conversations.list()).rejects.toMatchObject({
        code: "FORBIDDEN",
      });

      // carol is a "normal" user: the role gate denies before membership.
      const carolCaller = employeeCaller(carol, "normal");
      await expect(carolCaller.conversations.list()).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        carolCaller.messages.send({ conversationId: dm.id, body: "hi" }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });

    it("conversations.list returns only my conversations, newest activity first, with participants + last-message preview", async () => {
      const erinCaller = employeeCaller(erin);

      const dm = await erinCaller.conversations.createDm({ userId: alice });
      createdConversationIds.push(dm.id);
      const group = await employeeCaller(dave).conversations.createGroup({
        title: "Erin's Group",
        userIds: [erin, alice],
      });
      createdConversationIds.push(group.id);

      // Erin is fresh: exactly her two conversations, newest first. The
      // group was created after the DM and nothing has activity yet, so
      // the group leads; nothing of anyone else's leaks in (the
      // alice↔bob DM from the dedupe test must be absent).
      let list = await erinCaller.conversations.list();
      expect(
        list.map((c) => ({
          id: c.id,
          kind: c.kind,
          title: c.title,
          participantIds: c.participants.map((p) => p.id).sort(),
          lastMessage: c.lastMessage,
        })),
      ).toEqual([
        {
          id: group.id,
          kind: "group",
          title: "Erin's Group",
          participantIds: [alice, dave, erin].sort(),
          lastMessage: null,
        },
        {
          id: dm.id,
          kind: "dm",
          title: null,
          participantIds: [alice, erin].sort(),
          lastMessage: null,
        },
      ]);
      const dmEntry = list.find((c) => c.id === dm.id);
      expect(
        dmEntry?.participants.find((p) => p.id === erin)?.name,
      ).toBe("Erin Test");
      expect(list.map((c) => c.id)).not.toContain(aliceBobDmId);

      // A message in the DM moves it to the top (newest activity).
      await erinCaller.messages.send({ conversationId: dm.id, body: "ping" });
      list = await erinCaller.conversations.list();
      expect(list.map((c) => c.id)).toEqual([dm.id, group.id]);
      const dmAfter = list.find((c) => c.id === dm.id);
      expect(dmAfter?.lastMessage).toMatchObject({
        body: "ping",
        senderId: erin,
      });
      expect(dmAfter?.lastMessage?.createdAt).toBeInstanceOf(Date);

      // Scoping, other direction: alice sees conversations erin must
      // never see, and erin's two conversations are a subset of alice's
      // view (alice participates in both).
      const aliceList = await employeeCaller(alice).conversations.list();
      expect(aliceList.map((c) => c.id)).toContain(aliceBobDmId);
      const erinListAfter = await erinCaller.conversations.list();
      expect(erinListAfter.map((c) => c.id)).not.toContain(aliceBobDmId);
      for (const id of erinListAfter.map((c) => c.id)) {
        expect(aliceList.map((c) => c.id)).toContain(id);
      }
    });

    it("the partial unique index rejects a second DM row for the same pair at the DB level; group rows never collide", async () => {
      const db = getDb();
      const raceKey = `race:${RUN}`;

      const firstRows = await db
        .insert(chatConversations)
        .values({ kind: "dm", dmKey: raceKey })
        .returning();
      expect(firstRows).toHaveLength(1);
      createdConversationIds.push(firstRows[0]?.id ?? 0);

      let violation: unknown;
      try {
        await db
          .insert(chatConversations)
          .values({ kind: "dm", dmKey: raceKey });
        expect.unreachable("the partial unique index should reject this");
      } catch (error) {
        violation = error;
      }
      expect(violation).toBeInstanceOf(Error);
      // drizzle wraps the driver error ("Failed query: ..."); the
      // unique violation rides the cause chain (same chain
      // isUniqueViolation walks in the DM create retry).
      const cause = (violation as { cause?: { code?: string } }).cause;
      expect(cause?.code).toBe("23505");

      // Two group rows (dmKey NULL) coexist — the partial index only
      // scopes kind = 'dm'.
      const g1 = await db
        .insert(chatConversations)
        .values({ kind: "group", title: `g1-${RUN}` })
        .returning();
      const g2 = await db
        .insert(chatConversations)
        .values({ kind: "group", title: `g2-${RUN}` })
        .returning();
      expect(g1).toHaveLength(1);
      expect(g2).toHaveLength(1);
      createdConversationIds.push(g1[0]?.id ?? 0, g2[0]?.id ?? 0);
    });
  },
);