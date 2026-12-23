// Live text chat router (step 4 stage A) — implemented per
// docs/step4-ws-design.md §2.4, MINUS `chat.events.subscribe`: the SSE
// firehose subscription, the in-process fan-out registry and the per-user
// send rate limiter are stage B (design §8). The stage-B hook points are
// marked with `STAGE B` comments at their exact call sites.
//
// Security per design §5.3–5.4: `employeeProcedure` on every procedure
// (the route gate `requireEmployee()` lands with the stage-C UI), zod on
// every input at the boundary, and a per-conversation membership check
// inside every conversation-scoped resolver (`FORBIDDEN` otherwise —
// data-dependent, so not middleware). A nonexistent conversation and a
// conversation the caller is not in are indistinguishable (no existence
// oracle).
//
// The procedures are pure HTTP (query/mutation) — no SSE config or
// subscription code yet (stage B adds those, design §6.1).
import { TRPCError } from "@trpc/server";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { employeeProcedure, router } from "@bluevoid/trpc";
import { getDb, type DB } from "@bluevoid/db";
import { users } from "@bluevoid/user/schema";

import {
  chatConversations,
  chatConversationParticipants,
  chatMessages,
} from "./schema";
import {
  createDmZodSchema,
  createGroupZodSchema,
  listMessagesZodSchema,
  sendMessageZodSchema,
} from "./validator";

/**
 * dmKey — `${min(userId)}:${max(userId)}` (design §2.3). Order-independent:
 * both directions of a pair map to the same key, which is what makes the
 * partial unique index enforce "one DM per pair". Comparison is JS
 * lexicographic — the key is only ever computed here and compared by
 * equality, so it never meets a database collation.
 */
export function dmKeyFor(userIdA: string, userIdB: string): string {
  return userIdA < userIdB
    ? `${userIdA}:${userIdB}`
    : `${userIdB}:${userIdA}`;
}

/**
 * Postgres unique-violation detection for the DM find-or-create retry
 * (design §2.3: "transaction + catch is the simpler, provable path" —
 * `onConflictDoNothing` against a PARTIAL index is fiddly in
 * drizzle-kit 0.31). drizzle wraps driver errors in a
 * DrizzleQueryError ("Failed query: ...") — the SQLSTATE (postgres-js
 * puts it on `error.code`) and the duplicate-key message ride the
 * CAUSE chain, so both are walked.
 */
export function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5; depth++) {
    if (typeof current !== "object" || current === null) return false;
    const code = (current as { code?: unknown }).code;
    if (code === "23505") return true;
    const message = (current as { message?: unknown }).message;
    if (
      typeof message === "string" &&
      message.includes("duplicate key value")
    ) {
      return true;
    }
    const cause = (current as { cause?: unknown }).cause;
    if (cause === undefined || cause === current) return false;
    current = cause;
  }
  return false;
}

/**
 * messages.list page assembly (design §2.4). The query fetches
 * `limit + 1` rows newest-first (`id < beforeId ORDER BY id DESC`); the
 * extra row only answers "is there more". The page is then trimmed and
 * reversed into chronological (ascending) order.
 */
export function assembleMessagePage<T>(
  rowsNewestFirst: T[],
  limit: number,
): { messages: T[]; hasMore: boolean } {
  const hasMore = rowsNewestFirst.length > limit;
  const messages = (
    hasMore ? rowsNewestFirst.slice(0, limit) : rowsNewestFirst.slice()
  ).reverse();
  return { messages, hasMore };
}

/** The sort key a conversations.list entry needs (design §2.4). */
export type ConversationActivity = {
  id: number;
  createdAt: Date;
  lastMessage: { createdAt: Date } | null;
};

/**
 * Newest-activity-first ordering (design §2.4): the last message's
 * createdAt, else the conversation's own createdAt; ties broken by
 * conversation id descending (the newer conversation wins). Pure so the
 * ordering is unit-testable without a database.
 */
export function sortByRecentActivity<T extends ConversationActivity>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
    const aKey = (a.lastMessage?.createdAt ?? a.createdAt).getTime();
    const bKey = (b.lastMessage?.createdAt ?? b.createdAt).getTime();
    return bKey - aKey || b.id - a.id;
  });
}

/**
 * Per-conversation membership check (design §5.3): every
 * conversation-scoped procedure verifies the session user has a
 * `chat_conversation_participants` row for that conversation. Takes the
 * db explicitly so the check is testable against any client.
 */
export async function assertMembership(
  db: DB,
  conversationId: number,
  userId: string,
): Promise<void> {
  const participation = await db.query.chatConversationParticipants.findFirst(
    {
      where: and(
        eq(chatConversationParticipants.conversationId, conversationId),
        eq(chatConversationParticipants.userId, userId),
      ),
    },
  );
  if (!participation) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Not a participant of this conversation",
    });
  }
}

/** Retry bound for the DM find-or-create race (design §2.3). */
const DM_CREATE_MAX_ATTEMPTS = 3;

/** The conversation row shape the create mutations return. */
type ConversationRow = typeof chatConversations.$inferSelect;

async function findDmByKey(db: DB, dmKey: string): Promise<ConversationRow | undefined> {
  const found = await db.query.chatConversations.findFirst({
    where: and(
      eq(chatConversations.kind, "dm"),
      eq(chatConversations.dmKey, dmKey),
    ),
  });
  return found;
}

export const chatRouter = router({
  conversations: router({
    /**
     * My conversations, newest-activity first (design §2.4): id, kind,
     * title, participants (id/name/image), last message
     * `{ body, createdAt, senderId } | null`.
     */
    list: employeeProcedure.query(async ({ ctx }) => {
      const db = getDb();
      const userId = ctx.session.user.id;

      const participations = await db
        .select({
          conversationId: chatConversationParticipants.conversationId,
        })
        .from(chatConversationParticipants)
        .where(eq(chatConversationParticipants.userId, userId));
      const conversationIds = participations.map((p) => p.conversationId);
      if (conversationIds.length === 0) return [];

      const conversations = await db
        .select()
        .from(chatConversations)
        .where(inArray(chatConversations.id, conversationIds));

      const participantRows = await db
        .select({
          conversationId: chatConversationParticipants.conversationId,
          id: users.id,
          name: users.name,
          image: users.image,
        })
        .from(chatConversationParticipants)
        .innerJoin(users, eq(chatConversationParticipants.userId, users.id))
        .where(
          inArray(chatConversationParticipants.conversationId, conversationIds),
        );

      // Last message per conversation: max(id) per conversation, then the
      // rows themselves (two plain queries — the aggregate only carries
      // ids, the messages carry the preview payload).
      const lastMessageAggregates = await db
        .select({
          lastMessageId: sql<number>`max(${chatMessages.id})`.mapWith(Number),
        })
        .from(chatMessages)
        .where(inArray(chatMessages.conversationId, conversationIds))
        .groupBy(chatMessages.conversationId);
      const lastMessageIds = lastMessageAggregates.map(
        (row) => row.lastMessageId,
      );
      const lastMessages = lastMessageIds.length
        ? await db
            .select()
            .from(chatMessages)
            .where(inArray(chatMessages.id, lastMessageIds))
        : [];

      const participantsByConversation = new Map<
        number,
        { id: string; name: string | null; image: string | null }[]
      >();
      for (const row of participantRows) {
        const list =
          participantsByConversation.get(row.conversationId) ?? [];
        list.push({ id: row.id, name: row.name, image: row.image });
        participantsByConversation.set(row.conversationId, list);
      }
      const lastMessageByConversation = new Map<
        number,
        (typeof lastMessages)[number]
      >();
      for (const message of lastMessages) {
        lastMessageByConversation.set(message.conversationId, message);
      }

      const sorted = sortByRecentActivity(
        conversations.map((conversation) => ({
          id: conversation.id,
          kind: conversation.kind,
          title: conversation.title,
          createdAt: conversation.createdAt,
          lastMessage:
            lastMessageByConversation.get(conversation.id) ?? null,
          participants:
            participantsByConversation.get(conversation.id) ?? [],
        })),
      );

      return sorted.map((entry) => ({
        id: entry.id,
        kind: entry.kind,
        title: entry.title,
        participants: entry.participants,
        lastMessage: entry.lastMessage
          ? {
              body: entry.lastMessage.body,
              createdAt: entry.lastMessage.createdAt,
              senderId: entry.lastMessage.senderId,
            }
          : null,
      }));
    }),

    /**
     * Direct message conversation — transactional find-or-create by
     * dmKey with a retry on unique violation (design §2.3/§2.4). The
     * `conversation` fan-out event to both participants is stage B.
     */
    createDm: employeeProcedure
      .input(createDmZodSchema)
      .mutation(async ({ input, ctx }) => {
        const db = getDb();
        const currentUserId = ctx.session.user.id;
        const otherUserId = input.userId;

        if (otherUserId === currentUserId) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Cannot start a DM with yourself",
          });
        }

        const otherUser = await db.query.users.findFirst({
          where: eq(users.id, otherUserId),
          columns: { id: true },
        });
        if (!otherUser) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "User not found",
          });
        }

        const dmKey = dmKeyFor(currentUserId, otherUserId);

        for (let attempt = 1; attempt <= DM_CREATE_MAX_ATTEMPTS; attempt++) {
          const existing = await findDmByKey(db, dmKey);
          if (existing) {
            // The pair DM exists; by the transactional-insert invariant
            // (conversation + both participants in one transaction, or
            // nothing) both users are already participants.
            return existing;
          }
          try {
            const created = await db.transaction(async (tx) => {
              const inserted = await tx
                .insert(chatConversations)
                .values({
                  kind: "dm",
                  dmKey,
                  createdById: currentUserId,
                  updatedById: currentUserId,
                })
                .returning();
              const conversation = inserted[0];
              if (!conversation) {
                throw new Error(
                  "[ChatRouter]: DM conversation insert returned no row",
                );
              }
              await tx.insert(chatConversationParticipants).values([
                {
                  conversationId: conversation.id,
                  userId: currentUserId,
                  createdById: currentUserId,
                  updatedById: currentUserId,
                },
                {
                  conversationId: conversation.id,
                  userId: otherUserId,
                  createdById: currentUserId,
                  updatedById: currentUserId,
                },
              ]);
              return conversation;
            });
            // STAGE B (design §2.4): emit a `conversation` event to both
            // participants via the fan-out registry.
            return created;
          } catch (error) {
            // Lost the race: the partial unique index rejected our
            // INSERT because a concurrent createDm for the same pair
            // committed first — retry the find, which now sees their row.
            if (isUniqueViolation(error) && attempt < DM_CREATE_MAX_ATTEMPTS) {
              continue;
            }
            throw error;
          }
        }
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "DM create retries exhausted",
        });
      }),

    /**
     * Group conversation — title + 1–50 additional participants (design
     * §2.1/§2.4). The creator joins automatically; `userIds` are the
     * OTHERS (deduped, self-excluded, must exist — `FORBIDDEN` on
     * unknown). The `conversation` fan-out event to all is stage B.
     */
    createGroup: employeeProcedure
      .input(createGroupZodSchema)
      .mutation(async ({ input, ctx }) => {
        const db = getDb();
        const currentUserId = ctx.session.user.id;
        const title = input.title;

        const userIds = [
          ...new Set(input.userIds),
        ].filter((id) => id !== currentUserId);
        if (userIds.length === 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "A group needs at least one other participant",
          });
        }

        const existingUsers = await db
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.id, userIds));
        const existingIds = new Set(existingUsers.map((user) => user.id));
        const missing = userIds.filter((id) => !existingIds.has(id));
        if (missing.length > 0) {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: `Unknown user id(s): ${missing.join(", ")}`,
          });
        }

        const created = await db.transaction(async (tx) => {
          const inserted = await tx
            .insert(chatConversations)
            .values({
              kind: "group",
              title,
              createdById: currentUserId,
              updatedById: currentUserId,
            })
            .returning();
          const conversation = inserted[0];
          if (!conversation) {
            throw new Error(
              "[ChatRouter]: group conversation insert returned no row",
            );
          }
          await tx.insert(chatConversationParticipants).values(
            [currentUserId, ...userIds].map((userId) => ({
              conversationId: conversation.id,
              userId,
              createdById: currentUserId,
              updatedById: currentUserId,
            })),
          );
          return conversation;
        });
        // STAGE B (design §2.4): emit a `conversation` event to all
        // participants via the fan-out registry.
        return created;
      }),
  }),

  messages: router({
    /**
     * Persisted history, paginated (design §2.4): membership check;
     * `limit` 1–100 default 50; `beforeId` cursor (`id < beforeId`);
     * returns `{ messages (asc), hasMore }`.
     */
    list: employeeProcedure
      .input(listMessagesZodSchema)
      .query(async ({ input, ctx }) => {
        const db = getDb();
        const userId = ctx.session.user.id;
        const { conversationId, beforeId, limit } = input;

        await assertMembership(db, conversationId, userId);

        // limit + 1 rows newest-first; the extra row only answers
        // hasMore (pure trimming/reversal in assembleMessagePage).
        const rows = await db
          .select()
          .from(chatMessages)
          .where(
            and(
              eq(chatMessages.conversationId, conversationId),
              beforeId !== undefined
                ? sql`${chatMessages.id} < ${beforeId}`
                : undefined,
            ),
          )
          .orderBy(desc(chatMessages.id))
          .limit(limit + 1);

        const { messages, hasMore } = assembleMessagePage(rows, limit);
        return { messages, hasMore };
      }),

    /**
     * Send a text message (design §2.4): membership check, insert, and
     * (stage B) a `tracked(messageId, message)` emit to ALL participants
     * including the sender. The per-user send rate limiter (design §5.5:
     * 30/min sustained, burst 10 → `TOO_MANY_REQUESTS`) hooks in right
     * before the insert — see the STAGE B comment below.
     */
    send: employeeProcedure
      .input(sendMessageZodSchema)
      .mutation(async ({ input, ctx }) => {
        const db = getDb();
        const userId = ctx.session.user.id;
        const { conversationId, body } = input;

        await assertMembership(db, conversationId, userId);

        // STAGE B (design §5.5): per-user token-bucket rate limiter
        // (30/min sustained, burst 10) → TRPCError TOO_MANY_REQUESTS,
        // before the insert. The limiter is a module singleton in this
        // package (same home as the stage-B fan-out registry).
        const inserted = await db
          .insert(chatMessages)
          .values({
            conversationId,
            senderId: userId,
            body,
            createdById: userId,
            updatedById: userId,
          })
          .returning();
        const message = inserted[0];
        if (!message) {
          throw new Error("[ChatRouter]: message insert returned no row");
        }
        // STAGE B (design §2.4): emit tracked(message.id, message) to all
        // participants including the sender (clients dedupe by id).
        return message;
      }),
  }),
});