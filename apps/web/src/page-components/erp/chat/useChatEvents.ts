// The chat firehose hook (step 4 stage C) — docs/step4-ws-design.md
// §6.2 (cache integration) / §7.2 (connection state).
//
// ONE `chat.events.subscribe` subscription per mounted chat page
// (design §4: one EventSource GET per mounted subscription). It owns:
//
// - the presence map (snapshot on connect, live transitions after —
//   design §5.3: only OTHERS appear; the dots are for others),
// - message events → the conversation's thread cache entry
//   (`chatThreadKey`, reconciled by id — at-least-once delivery, the
//   sender's own echo included),
// - conversation events → `chat.conversations.list` invalidation
//   (the list is eventually consistent by design §4),
// - the connection state for the subtle "reconnecting" hint (§7.2:
//   react-query state on the subscription, no bespoke WS widget).
//
// The `restore-id` SSE frame is producer protocol (stage-B notes) —
// tRPC consumes it internally; it never reaches `onData`. Message
// events are fanned out through `tracked()` (design §4: the SSE id
// backs `Last-Event-ID` resume), so tRPC delivers them to the client
// wrapped as `TrackedData<ChatMessageEvent>` (`{ id, data }`); the
// presence/conversation events ride untracked and arrive bare. `onData`
// unwraps the tracked envelope before dispatching.
//
// SSR: `useSubscription` starts inside an effect, so the subscription
// never runs server-side (design §6.2 — verified against the pinned
// @trpc/react-query 11.37.2 dist).
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import type { ChatEvent } from "@bluevoid/chat"

import { trpc } from "@/lib/trpc"

import type { ChatPresenceMap, ChatThreadState } from "./chatTypes"
import { chatThreadKey, reconcileMessage } from "./chatThreadStore"

export type ChatEventsApi = {
  /** userId → online, for users sharing ≥ 1 conversation (self excluded). */
  presence: ChatPresenceMap
  /** True while the firehose stream is live (`status === "pending"`). */
  isLive: boolean
  /**
   * True once the stream has been live at least once and is now
   * reconnecting (or terminally errored) — drives the "reconnecting"
   * hint. The initial connect does NOT trigger it (no flash on load).
   */
  isReconnecting: boolean
}

export function useChatEvents(): ChatEventsApi {
  const utils = trpc.useUtils()
  const queryClient = useQueryClient()
  const [presence, setPresence] = useState<ChatPresenceMap>({})
  const [hasBeenLive, setHasBeenLive] = useState(false)

  const subscription = trpc.chat.events.subscribe.useSubscription(undefined, {
    onData: (event) => {
      // Unwrap the `tracked()` envelope: message events arrive as
      // `{ id, data }`, presence/conversation events arrive bare. The
      // `in` check narrows the union (only TrackedData has `data`).
      const chatEvent: ChatEvent = "data" in event ? event.data : event

      switch (chatEvent.type) {
        case "presence":
          if (chatEvent.kind === "snapshot") {
            // The snapshot is authoritative for the whole map (it is
            // re-emitted on every (re)subscribe — design §4).
            setPresence(
              Object.fromEntries(
                chatEvent.onlineUserIds.map((userId) => [userId, true])
              )
            )
          } else {
            setPresence((prev) => ({
              ...prev,
              [chatEvent.userId]: chatEvent.online,
            }))
          }
          break
        case "message": {
          // Append to the thread's cache entry IF it exists (the thread
          // is mounted). A non-existent entry means the thread is not
          // open — its next mount refetches the latest page from the
          // server anyway (mergeLatestPage), so no state is invented
          // here. setQueryData's updater returning undefined is a
          // no-op (verified against the pinned @tanstack/query-core).
          queryClient.setQueryData(
            chatThreadKey(chatEvent.conversationId),
            (prev: ChatThreadState | undefined) =>
              prev ? reconcileMessage(prev, chatEvent.message) : prev
          )
          void utils.chat.conversations.list.invalidate()
          break
        }
        case "conversation":
          // Created-conversation events fire on creation only (stage-B
          // notes) — the find path announces nothing.
          void utils.chat.conversations.list.invalidate()
          break
      }
    },
  })

  // Track "has been live" for the reconnecting hint: status "pending"
  // means the stream opened (onStarted) and stays pending across data.
  useEffect(() => {
    if (subscription.status === "pending") setHasBeenLive(true)
  }, [subscription.status])

  const isLive = subscription.status === "pending"
  return {
    presence,
    isLive,
    isReconnecting:
      !isLive &&
      subscription.status !== "idle" &&
      (hasBeenLive || subscription.status === "error"),
  }
}
