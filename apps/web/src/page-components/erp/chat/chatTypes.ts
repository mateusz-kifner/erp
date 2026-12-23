// Chat UI types (step 4 stage C) — docs/step4-ws-design.md §7 (GUI
// direction) / §6.2 (cache integration).
//
// The thread's message list lives in the react-query cache under
// `chatThreadKey(conversationId)` (see ./chatThreadStore.ts) so the
// subscription hook (./useChatEvents — mounted once per chat page) and
// the thread component can both update it without prop drilling or a
// bespoke event bus.
import type { inferRouterOutputs } from "@trpc/server"

import type { AppRouter } from "@/server/router"

type RouterOutputs = inferRouterOutputs<AppRouter>

/** One entry of `chat.conversations.list` (tRPC-inferred, drift-proof). */
export type ChatConversationListEntry =
  RouterOutputs["chat"]["conversations"]["list"][number]

/** A participant summary inside a conversation entry. */
export type ChatParticipant = ChatConversationListEntry["participants"][number]

/**
 * One rendered row of a thread: a persisted server message, or an
 * optimistic pending send that the server has not acknowledged yet
 * (`id === null`, `pending === true`).
 */
export type ChatThreadItem = {
  /** Stable React key — `m-<id>` for server messages, `pending-<n>` for optimistic ones. */
  key: string
  /** Server message id; `null` while the send is still optimistic. */
  id: number | null
  senderId: string
  body: string
  createdAt: Date
  /** True while the send has not been acknowledged by the server. */
  pending?: boolean
}

/**
 * The react-query cache entry for one conversation thread.
 *
 * `items` is ascending by id (optimistic items ride at the end until
 * the server echo replaces them in place). `oldestId` is the
 * `beforeId` cursor for the next older page.
 */
export type ChatThreadState = {
  items: ChatThreadItem[]
  /** Older messages exist beyond what is loaded (`beforeId` cursor available). */
  hasMore: boolean
  /** Smallest persisted id in `items` — the load-more cursor. */
  oldestId: number | null
}

/** Presence map: userId → online. Only OTHERS appear (server-side rule, design §5.3). */
export type ChatPresenceMap = Record<string, boolean>
