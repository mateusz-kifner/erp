// @bluevoid/chat — live text chat (step 4).
//
// Owns the chat tables (chat_conversations,
// chat_conversation_participants, chat_messages — schema per
// docs/step4-ws-design.md §2.3) and the chat router (§2.4). Stage A
// ships the schema + the five HTTP procedures; the SSE firehose
// subscription, the fan-out registry and the send rate limiter are
// stage B, and the chat UI is stage C (§8).
export * from "./schema";
export { chatRouter } from "./router";