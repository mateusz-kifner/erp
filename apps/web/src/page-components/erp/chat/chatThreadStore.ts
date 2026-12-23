// Chat thread cache store (step 4 stage C) — the pure update functions
// behind the react-query entry `chatThreadKey(conversationId)`.
//
// Why a plain cache entry instead of a tRPC-managed query: the thread
// needs THREE writers (the initial/latest-page fetch, the SSE firehose
// events from ./useChatEvents, and the optimistic send), plus a
// `beforeId` "load older" flow that does not map onto useInfiniteQuery's
// cursor injection (tRPC v11 injects pageParam as `cursor`; the API's
// cursor field is `beforeId`). Keeping the state in one cache entry
// with pure updaters makes every writer's merge explicit and testable.
//
// Recorded decisions:
// - Delivery is at-least-once (design §4 / stage-B notes) and the sender
//   receives their own echo (design §2.4), so every append reconciles by
//   message id and replaces the matching optimistic item in place.
// - Server appends insert BEFORE the first optimistic item: an echo can
//   only be delivered after its own commit, so a pending item that is
//   still pending while a newer server message arrives means the pending
//   send committed LATER — keeping pendings last preserves ascending id
//   order in that race (the common case stays exact via the in-place
//   replacement).
// - `mergeLatestPage` runs on every thread mount (staleTime 0): the
//   server's latest page is authoritative for recent history, previously
//   loaded older pages and in-flight pendings survive the merge. This is
//   what keeps a reopened thread exact without a bespoke resume cursor
//   (the SSE resume covers the mounted case; the remount refetch covers
//   the unmounted gap).
import type { ChatMessageRow } from "@bluevoid/chat"

import type { ChatThreadItem, ChatThreadState } from "./chatTypes"

/** One page of history — the `chat.messages.list` output shape. */
export type ChatMessagePage = {
  messages: ChatMessageRow[]
  hasMore: boolean
}

export const CHAT_THREAD_PAGE_SIZE = 50

/** The react-query key of one conversation's thread state. */
export function chatThreadKey(conversationId: number): readonly unknown[] {
  return ["chat", "thread", conversationId]
}

let pendingCounter = 0

function toThreadItem(message: ChatMessageRow): ChatThreadItem {
  return {
    key: `m-${message.id}`,
    id: message.id,
    senderId: message.senderId,
    body: message.body,
    createdAt: message.createdAt,
  }
}

/** Fresh state from a `chat.messages.list` page (no prior cache). */
export function stateFromPage(page: ChatMessagePage): ChatThreadState {
  const items = page.messages.map(toThreadItem)
  return {
    items,
    hasMore: page.hasMore,
    oldestId: items[0]?.id ?? null,
  }
}

/**
 * Merge a freshly fetched latest page into existing state: keep the
 * previously loaded OLDER pages (ids below the fresh page's oldest),
 * keep in-flight pendings (their send continuations reconcile them),
 * and let the fresh page be authoritative for everything recent.
 */
export function mergeLatestPage(
  prev: ChatThreadState | undefined,
  page: ChatMessagePage
): ChatThreadState {
  if (!prev) return stateFromPage(page)

  const freshItems = page.messages.map(toThreadItem)
  const freshOldestId = freshItems[0]?.id ?? null

  const older =
    freshOldestId === null
      ? prev.items.filter((item) => item.id !== null)
      : prev.items.filter((item) => item.id !== null && item.id < freshOldestId)
  const pendings = prev.items.filter((item) => item.id === null)

  const seen = new Set<number>()
  const merged: ChatThreadItem[] = []
  for (const item of [...older, ...freshItems]) {
    if (item.id === null) continue
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }

  return {
    items: [...merged, ...pendings],
    // `older.length > 0` keeps the load-more affordance when previously
    // loaded pages exist; a redundant extra fetch at the very beginning
    // of history is the accepted edge (the empty page clears the flag).
    hasMore: page.hasMore || older.length > 0,
    oldestId: merged.find((item) => item.id !== null)?.id ?? null,
  }
}

/**
 * Reconcile a server message into the state — the single entry point
 * for both the SSE echo (./useChatEvents) and the send mutation's
 * success continuation. Idempotent: a second call for the same id is a
 * no-op, so the echo-arrives-first and mutation-resolves-first orderings
 * converge.
 *
 * `pendingKey` (when known — the mutation's own optimistic item) pins
 * the replacement exactly; otherwise the first pending with the same
 * sender+body is claimed (the echo's view of the same send).
 */
export function reconcileMessage(
  state: ChatThreadState,
  message: ChatMessageRow,
  pendingKey?: string
): ChatThreadState {
  if (state.items.some((item) => item.id === message.id)) return state

  const item = toThreadItem(message)

  let index =
    pendingKey !== undefined
      ? state.items.findIndex((candidate) => candidate.key === pendingKey)
      : -1
  if (index < 0) {
    index = state.items.findIndex(
      (candidate) =>
        candidate.id === null &&
        candidate.senderId === message.senderId &&
        candidate.body === message.body
    )
  }
  if (index >= 0) {
    const items = state.items.slice()
    items[index] = item
    return { ...state, items }
  }

  return appendServerItem(state, item)
}

/** Append a server item, keeping ascending order around pendings (see header). */
function appendServerItem(
  state: ChatThreadState,
  item: ChatThreadItem
): ChatThreadState {
  const firstPendingIndex = state.items.findIndex(
    (candidate) => candidate.id === null
  )
  const items =
    firstPendingIndex < 0
      ? [...state.items, item]
      : [
          ...state.items.slice(0, firstPendingIndex),
          item,
          ...state.items.slice(firstPendingIndex),
        ]
  return {
    ...state,
    items,
    oldestId:
      items.find((candidate) => candidate.id !== null)?.id ?? state.oldestId,
  }
}

/** Prepend a loaded older page (the "load more" flow). */
export function prependOlderPage(
  state: ChatThreadState,
  page: ChatMessagePage
): ChatThreadState {
  const existingIds = new Set(
    state.items.map((item) => item.id).filter((id): id is number => id !== null)
  )
  const fresh = page.messages
    .filter((message) => !existingIds.has(message.id))
    .map(toThreadItem)

  const items = [...fresh, ...state.items]
  return {
    items,
    hasMore: page.hasMore,
    oldestId: items.find((item) => item.id !== null)?.id ?? state.oldestId,
  }
}

/** Insert an optimistic pending send at the end; returns its key. */
export function addPending(
  state: ChatThreadState,
  senderId: string,
  body: string
): { state: ChatThreadState; pendingKey: string } {
  pendingCounter += 1
  const pendingKey = `pending-${pendingCounter}`
  const item: ChatThreadItem = {
    key: pendingKey,
    id: null,
    senderId,
    body,
    createdAt: new Date(),
    pending: true,
  }
  return { state: { ...state, items: [...state.items, item] }, pendingKey }
}

/** Drop an optimistic pending send (the send mutation failed). */
export function removePending(
  state: ChatThreadState,
  pendingKey: string
): ChatThreadState {
  return {
    ...state,
    items: state.items.filter((item) => item.key !== pendingKey),
  }
}
