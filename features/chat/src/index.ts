// @bluevoid/chat — live text chat (step 4).
//
// Owns the chat tables (chat_conversations,
// chat_conversation_participants, chat_messages — schema per
// docs/step4-ws-design.md §2.3) and the chat router (§2.4). Stage A
// shipped the schema + the five HTTP procedures; stage B adds the live
// transport: the `chat.events.subscribe` SSE firehose (§2.4), the
// in-process fan-out registry + presence (§5.3, ./registry.ts) and the
// per-user send rate limiter (§5.5, ./limiter.ts). The chat UI is
// stage C (§8).
export * from "./schema";
export { chatRouter } from "./router";
// Stage-B live-transport internals, exported for the gated integration
// suite and the stage-C UI (event payload types for the firehose
// consumer; the limiter singleton for tests).
export {
  chatEventHub,
  createChatEventHub,
  type ChatEvent,
  type ChatEventHub,
  type ChatEventHubDeps,
  type ChatMessageEvent,
  type ChatConversationEvent,
  type ChatPresenceSnapshotEvent,
  type ChatPresenceUpdateEvent,
  type ChatMessageRow,
  type ChatConversationRow,
} from "./registry";
export {
  sendRateLimiter,
  createRateLimiter,
  SEND_BURST_CAPACITY,
  SEND_SUSTAINED_PER_MINUTE,
  type RateLimiter,
} from "./limiter";
export { createEventQueue, type EventQueue } from "./queue";
