// The email live-events hook (step 6.4 stage S10) —
// docs/step6-email-modernization-plan.md §6.2 ("SSE push": client hook
// `useEmailEvents` mirrors `useChatEvents`) / §7 row S10 (this file is
// in the row's Touches column).
//
// ONE `email.events.subscribe` subscription per mounted email page
// (the chat firehose pattern — useChatEvents.ts). It owns:
//
// - new-mail events → invalidation of the store caches the event
//   touched: `emailMessage.list` AND `emailMessage.listThreads` (the S5
//   obligation — a new message can change a thread's latest/count/
//   unread) plus `emailMessage.folderCounts` (the §6.3 unread badges).
//   Whole-family invalidation, the chat precedent (`conversations.list
//   .invalidate()`): over-invalidation only marks caches stale; the S12+
//   stages can narrow per-mailbox if the refetch cost ever matters.
// - sync-start/progress/sync-done/sync-error → `email.syncStatus`
//   invalidation — the state row the §6.2 client-driven interval polls
//   and the S14 sync indicator renders.
// - the connection state for the subtle "reconnecting" hint (§6.2;
//   useChatEvents' isLive/isReconnecting semantics, verbatim).
//
// S14 (step 6.4, plan §7 row S14 "new-mail pill + aria-live") ADDS two
// surfaces to the returned API on top of the invalidations:
// - `progress` — the LATEST progress event since mount ({processed,
//   total}), feeding the sync panel's bar between sync-start and
//   sync-done (the state row itself carries no in-run counter).
//   The subscription is credential-scoped by the caller, so the events
//   are this account's; a second tab syncing a DIFFERENT mailbox of the
//   same credential would feed the bar too (recorded edge — one mounted
//   page per account is the norm).
// - `newMailCount` / `clearNewMailCount` — new-mail events seen since
//   mount drive the list's "new mail" pill; the page clears it when the
//   pill is clicked (the lists themselves are already reconciled by the
//   invalidations above — the pill is the §4.7 announcement + the
//   scroll-to-top affordance).
//
// Resume is native: new-mail events ride `tracked()` (SSE id = message
// id), so a reconnecting EventSource replays missed mail via
// Last-Event-ID with nothing to do client-side (stage-B notes); the
// `restore-id` frame is producer protocol and never reaches `onData`.
// Sync events arrive wrapped as `TrackedData` only for new-mail — the
// sync classes ride untracked; `onData` unwraps before dispatching.
//
// SSR: `useSubscription` starts inside an effect, so the subscription
// never runs server-side (the chat §6.2 note).
//
// MOUNTED by ./EmailClientPage since S14 (step 6.4) — one subscription per
// mounted email page, scoped to the selected account's credential id.
import { useCallback, useEffect, useState } from "react"

import type { SyncEvent } from "@bluevoid/email"

import { trpc } from "@/lib/trpc"

export type EmailEventsApi = {
  /** True while the firehose stream is live (`status === "pending"`). */
  isLive: boolean
  /**
   * True once the stream has been live at least once and is now
   * reconnecting (or terminally errored) — drives the "reconnecting"
   * hint. The initial connect does NOT trigger it (no flash on load).
   */
  isReconnecting: boolean
  /**
   * The latest `progress` event since mount (the sync panel's bar — see
   * the S14 note above); null before the first progress event.
   */
  progress: { processed: number; total: number } | null
  /** New-mail events seen since mount (the list's "new mail" pill). */
  newMailCount: number
  /** Clears the pill counter (the pill click consumes it). */
  clearNewMailCount: () => void
}

export function useEmailEvents(credentialId?: number): EmailEventsApi {
  const utils = trpc.useUtils()
  const [hasBeenLive, setHasBeenLive] = useState(false)
  const [progress, setProgress] = useState<{
    processed: number
    total: number
  } | null>(null)
  const [newMailCount, setNewMailCount] = useState(0)

  const clearNewMailCount = useCallback(() => setNewMailCount(0), [])

  // The input object is rebuilt per render but content-equal keys hash
  // equal (react-query's default hash function) — no resubscribe churn.
  const subscription = trpc.email.events.subscribe.useSubscription(
    credentialId === undefined ? undefined : { credentialId },
    {
      onData: (event) => {
        // Unwrap the `tracked()` envelope (the chat precedent):
        // new-mail events arrive as `{ id, data }`, the sync classes
        // ride bare. The `in` check narrows the union (only TrackedData
        // has `data`).
        const emailEvent: SyncEvent = "data" in event ? event.data : event

        switch (emailEvent.type) {
          case "new-mail":
            // The S5 obligation: BOTH list and listThreads (a new
            // message changes a thread's latest/count/unread), plus the
            // unread badges (§6.3).
            void utils.emailMessage.list.invalidate()
            void utils.emailMessage.listThreads.invalidate()
            void utils.emailMessage.folderCounts.invalidate()
            // S14: the pill counter (§7 row S14 "new-mail pill").
            setNewMailCount((count) => count + 1)
            break
          case "sync-start":
          case "sync-done":
          case "sync-error":
            // The state row the sync indicator + the §6.2 interval poll.
            void utils.email.syncStatus.invalidate()
            break
          case "progress":
            void utils.email.syncStatus.invalidate()
            // S14: the in-run counter the sync panel's bar renders.
            setProgress({
              processed: emailEvent.processed,
              total: emailEvent.total,
            })
            break
        }
      },
    }
  )

  // Track "has been live" for the reconnecting hint: status "pending"
  // means the stream opened (onStarted) and stays pending across data.
  useEffect(() => {
    if (subscription.status === "pending") setHasBeenLive(true)
  }, [subscription.status])

  const isLive = subscription.status === "pending"
  return {
    isLive,
    isReconnecting:
      !isLive &&
      subscription.status !== "idle" &&
      (hasBeenLive || subscription.status === "error"),
    progress,
    newMailCount,
    clearNewMailCount,
  }
}
