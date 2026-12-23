// In-process chat fan-out registry (step 4 stage B) — docs/step4-ws-
// design.md §5.3 (firehose) / §4 (same-process topology) / decision log
// #6 (presence = live-subscription registry).
//
// The registry is the heart of the same-process topology: `chat.messages.
// send` runs in the TanStack Start server process, and so do the SSE
// subscription streams, so fan-out needs no IPC — a module singleton
// mapping userId → its live subscription push functions. (Design §3:
// this is precisely what a separate WS process on PORT+1 could NOT do
// without a cross-process bus.)
//
// Recorded decisions:
// - Events are PLAIN domain objects here; the `tracked()` SSE envelope
//   is applied at the subscription boundary (router.ts) — the registry
//   stays transport-agnostic and unit-testable without tRPC wire types.
// - Participant lookups happen at PUBLISH time (fresh DB reads), not
//   from a cached map: conversation membership changes (createGroup /
//   createDm) must reach subscribers who connected before the
//   conversation existed. Fast path: with zero live subscribers no DB
//   query runs at all, so sends cost nothing while chat is closed.
// - Presence transitions (online on a user's FIRST live subscription,
//   offline on its LAST) are delivered to the user's contacts only —
//   users sharing ≥ 1 conversation with them, self excluded (design
//   §5.3 privacy filter; the snapshot carries the same rule). A user
//   never receives presence about themself — the dots are for OTHERS.
// - Delivery is best-effort: a publish whose participant lookup fails
//   is logged, never thrown — the triggering mutation has already
//   committed, and failing its response would invite client retries
//   (duplicate messages).
// - Known v1 limitation (recorded): two rapid subscribe/unsubscribe
//   cycles for one user can interleave their async transition deliveries
//   out of order; the next snapshot (every reconnect) self-heals. Not
//   worth per-user sequencing in a single-process v1.
import { aliasedTable, and, eq, ne } from "drizzle-orm";

import { getDb } from "@bluevoid/db";

import {
  type chatConversations,
  chatConversationParticipants,
  type chatMessages,
} from "./schema";

/** Message row shape (registry events carry the persisted rows). */
export type ChatMessageRow = typeof chatMessages.$inferSelect;
/** Conversation row shape. */
export type ChatConversationRow = typeof chatConversations.$inferSelect;

/** A message landed in a conversation (design §2.4 fan-out row). */
export type ChatMessageEvent = {
  type: "message";
  conversationId: number;
  message: ChatMessageRow;
};

/** A conversation was created (design §2.4 fan-out row). */
export type ChatConversationEvent = {
  type: "conversation";
  conversation: ChatConversationRow;
};

/**
 * Presence on (re)connect (design §2.4/§4): the online subset of the
 * subscriber's contacts, as the initial state of the client's presence
 * map. Re-emitted on every subscribe so reconnects self-heal.
 */
export type ChatPresenceSnapshotEvent = {
  type: "presence";
  kind: "snapshot";
  onlineUserIds: string[];
};

/** A contact went online/offline (live transition). */
export type ChatPresenceUpdateEvent = {
  type: "presence";
  kind: "update";
  userId: string;
  online: boolean;
};

export type ChatEvent =
  | ChatMessageEvent
  | ChatConversationEvent
  | ChatPresenceSnapshotEvent
  | ChatPresenceUpdateEvent;

/**
 * The registry's external dependencies — DB reads, injected so the hub
 * logic is unit-testable without a database. The production singleton
 * wires these to `getDb()` reads of `chat_conversation_participants`.
 */
export type ChatEventHubDeps = {
  /** Every participant user id of a conversation (fresh). */
  participantsOfConversation: (conversationId: number) => Promise<string[]>;
  /** User ids sharing ≥ 1 conversation with `userId` (self excluded). */
  contactsOf: (userId: string) => Promise<string[]>;
};

export type ChatEventHub = {
  /**
   * Register a live subscription's push function. Returns the
   * unregister function (idempotent). A user is online while ≥ 1
   * registration exists (design §2.1 minimal presence); the first
   * registration fires an online transition, the last an offline one.
   */
  register: (userId: string, push: (event: ChatEvent) => void) => () => void;
  /** True while ≥ 1 live subscription exists for the user. */
  isOnline: (userId: string) => boolean;
  /** Fan a sent message to every live participant subscriber (incl. sender). */
  publishMessage: (message: ChatMessageRow) => Promise<void>;
  /** Fan a created conversation to every live participant subscriber. */
  publishConversation: (conversation: ChatConversationRow) => Promise<void>;
  /** The presence snapshot a (re)connecting subscriber receives first. */
  presenceSnapshotFor: (userId: string) => Promise<ChatPresenceSnapshotEvent>;
};

export function createChatEventHub(deps: ChatEventHubDeps): ChatEventHub {
  /** userId → push functions of that user's live subscriptions. */
  const subscribers = new Map<string, Set<(event: ChatEvent) => void>>();

  const isOnline = (userId: string): boolean =>
    (subscribers.get(userId)?.size ?? 0) > 0;

  /** Deliver an event to every live subscription of every target user. */
  const deliver = (userIds: string[], event: ChatEvent): void => {
    for (const userId of userIds) {
      const pushes = subscribers.get(userId);
      if (!pushes) continue;
      // Copy: unregister during iteration must not disturb this fan-out.
      for (const push of [...pushes]) {
        push(event);
      }
    }
  };

  /**
   * Best-effort presence delivery to the affected user's contacts.
   * Never throws (the register/unregister caller is a committed code
   * path — the subscription is live either way).
   */
  const deliverPresence = async (
    update: ChatPresenceUpdateEvent,
  ): Promise<void> => {
    try {
      const contacts = await deps.contactsOf(update.userId);
      deliver(contacts, update);
    } catch (error) {
      console.error("[ChatHub]: presence delivery failed", error);
    }
  };

  const register: ChatEventHub["register"] = (userId, push) => {
    let pushes = subscribers.get(userId);
    const isFirstSubscription = !pushes || pushes.size === 0;
    if (!pushes) {
      pushes = new Set();
      subscribers.set(userId, pushes);
    }
    pushes.add(push);
    if (isFirstSubscription) {
      void deliverPresence({
        type: "presence",
        kind: "update",
        userId,
        online: true,
      });
    }

    let unregistered = false;
    return () => {
      if (unregistered) return;
      unregistered = true;
      const current = subscribers.get(userId);
      if (!current) return;
      current.delete(push);
      if (current.size === 0) {
        subscribers.delete(userId);
        void deliverPresence({
          type: "presence",
          kind: "update",
          userId,
          online: false,
        });
      }
    };
  };

  /**
   * Shared fan-out for conversation-scoped events: fast path with zero
   * subscribers (no DB read), then fresh participant lookup, then
   * delivery. Best-effort — logged, never thrown.
   */
  const publishToConversation = async (
    conversationId: number,
    makeEvent: (participants: string[]) => ChatEvent,
  ): Promise<void> => {
    if (subscribers.size === 0) return;
    try {
      const participants = await deps.participantsOfConversation(
        conversationId,
      );
      deliver(participants, makeEvent(participants));
    } catch (error) {
      console.error(
        `[ChatHub]: fan-out failed for conversation ${conversationId}`,
        error,
      );
    }
  };

  return {
    register,
    isOnline,
    publishMessage: (message) =>
      publishToConversation(message.conversationId, () => ({
        type: "message",
        conversationId: message.conversationId,
        message,
      })),
    publishConversation: (conversation) =>
      publishToConversation(conversation.id, () => ({
        type: "conversation",
        conversation,
      })),
    presenceSnapshotFor: async (userId) => {
      const contacts = await deps.contactsOf(userId);
      const onlineUserIds = contacts.filter((contactId) => isOnline(contactId));
      return {
        type: "presence",
        kind: "snapshot",
        onlineUserIds,
      };
    },
  };
}

/**
 * The production singleton — one per process (design §4: the fan-out
 * registry and the mutations live in the same TanStack Start process).
 * Deps are the DB reads this package owns; the hub logic itself is the
 * factory above, unit-tested against fakes.
 */
// Self-join aliases over the participants table (contacts query below).
// drizzle-orm 0.45.4 names this helper `aliasedTable` (the legacy
// 0.32-era `alias` export no longer exists).
const participationMine = aliasedTable(chatConversationParticipants, "mine");
const participationOthers = aliasedTable(
  chatConversationParticipants,
  "others",
);

export const chatEventHub = createChatEventHub({
  participantsOfConversation: async (conversationId) => {
    const db = getDb();
    const rows = await db
      .select({ userId: chatConversationParticipants.userId })
      .from(chatConversationParticipants)
      .where(
        eq(chatConversationParticipants.conversationId, conversationId),
      );
    return rows.map((row) => row.userId);
  },
  contactsOf: async (userId) => {
    const db = getDb();
    // Self-join on conversation: every participant of every conversation
    // the user is in, minus the user themself (the §5.3 privacy filter —
    // presence is about OTHERS). Deduped in JS: a pair sharing several
    // conversations yields several rows per contact.
    const rows = await db
      .select({ userId: participationOthers.userId })
      .from(participationMine)
      .innerJoin(
        participationOthers,
        eq(participationMine.conversationId, participationOthers.conversationId),
      )
      .where(
        and(
          eq(participationMine.userId, userId),
          ne(participationOthers.userId, userId),
        ),
      );
    return [...new Set(rows.map((row) => row.userId))];
  },
});
