// EmailSyncPanel.tsx — step 6.4 S14 (plan §7 row S14 "sync button /
// progress / last-synced"): the sidebar's sync section for the CURRENT
// mailbox. Reads the stored state row (`email.syncStatus`), fires
// `email.sync`, and renders the §6.2 status line + the in-run progress
// bar fed by the S10 event stream's `progress` events (./useEmailEvents).
//
// Recorded decisions:
// - §6.2 client-driven interval, STRICT reading: `syncStatus` polls every
//   60s; the panel auto-fires a sync ONLY when the row says status
//   "idle" AND the last sync finished more than ~55s ago (the poll
//   cadence guarantees a fire at most every ~60s). A NULL row (never
//   synced) is MANUAL-ONLY — a folder the user has never synced stays
//   that way until they press the button; an "error" row is a manual
//   retry (the failure card carries the retry).
// - The 60s re-fire guard ref pins the cadence even when SSE
//   invalidations re-render the panel faster than the poll.
// - The status line is role="status" (implicit aria-live polite): state
//   changes announce without stealing focus (§4.7's a11y posture).
// - Progress needs no interpolation: the counter renders as
//   "processed/total" beside the static label, the bar carries the
//   localized aria-label.
import { useEffect, useRef } from "react"
import { useTranslation } from "@bluevoid/i18n"
import { IconAlertCircle, IconRefresh } from "@tabler/icons-react"

import Button from "@/components/ui/Button"
import { Progress } from "@/components/ui/Progress"
import dayjs from "@/lib/dayjs"
import { trpc } from "@/lib/trpc"

interface EmailSyncPanelProps {
  credentialId: number
  /** The selected mailbox — the panel tracks THIS folder's state row. */
  mailbox: string
  /** SSE connection pieces (./useEmailEvents, mounted by the page). */
  isReconnecting: boolean
  progress: { processed: number; total: number } | null
}

const POLL_INTERVAL_MS = 60_000
/** Auto-fire threshold: the row must be older than this (§6.2's ~60s). */
const AUTO_FIRE_AFTER_MS = 55_000

function EmailSyncPanel({
  credentialId,
  mailbox,
  isReconnecting,
  progress,
}: EmailSyncPanelProps) {
  const t = useTranslation()

  const syncStatus = trpc.email.syncStatus.useQuery(
    { credentialId, mailbox },
    {
      refetchInterval: POLL_INTERVAL_MS,
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    }
  )
  const row = syncStatus.data
  const rowStatus = row?.status

  const utils = trpc.useUtils()
  const syncMutation = trpc.email.sync.useMutation({
    onSuccess: () => {
      // The SSE sync-done already invalidates; this covers the
      // stream-less fallback (the mutation outcome never throws).
      void utils.email.syncStatus.invalidate()
      void utils.emailMessage.invalidate()
    },
  })

  // The §6.2 auto-fire (see the header): ref-scoped mutate so the effect
  // keys on the state row alone — mutation identity churn never re-fires.
  const mutateRef = useRef(syncMutation.mutate)
  useEffect(() => {
    mutateRef.current = syncMutation.mutate
  })
  const lastFireRef = useRef(0)
  useEffect(() => {
    if (row === undefined || row === null) return // loading / never synced
    if (row.status !== "idle") return // syncing (engine-owned) / error (manual)
    if (row.lastSyncedAt === null) return
    const now = Date.now()
    if (now - new Date(row.lastSyncedAt).getTime() < AUTO_FIRE_AFTER_MS) return
    if (now - lastFireRef.current < POLL_INTERVAL_MS) return
    lastFireRef.current = now
    mutateRef.current({ credentialId, mailbox })
  }, [row, credentialId, mailbox])

  const isSyncing = rowStatus === "syncing" || syncMutation.isPending
  const showProgress = isSyncing && progress !== null && progress.total > 0

  return (
    <div className="border-b p-2">
      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="h-8 w-8 shrink-0"
          disabled={isSyncing}
          onClick={() => syncMutation.mutate({ credentialId, mailbox })}
          aria-label={t.emailClient.sync.sync}
          title={t.emailClient.sync.sync}
        >
          <IconRefresh className={isSyncing ? "animate-spin" : undefined} />
        </Button>
        <div
          role="status"
          aria-live="polite"
          className="min-w-0 flex-1 text-xs text-muted-foreground"
        >
          {syncStatus.isLoading ? (
            t.loading
          ) : isSyncing ? (
            <span className="flex items-center gap-1.5">
              <span>{t.emailClient.sync.syncing}</span>
              {showProgress && progress !== null && (
                <span className="shrink-0 tabular-nums">
                  {progress.processed}/{progress.total}
                </span>
              )}
            </span>
          ) : rowStatus === "error" ? (
            <span
              className="flex items-center gap-1.5"
              title={row?.lastError ?? undefined}
            >
              <IconAlertCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
              <span className="min-w-0 truncate text-destructive">
                {t.emailClient.sync.failed}
              </span>
              <button
                type="button"
                onClick={() => syncMutation.mutate({ credentialId, mailbox })}
                className="ml-auto shrink-0 font-medium text-[#E8590C] hover:underline"
              >
                {t.emailClient.sync.retry}
              </button>
            </span>
          ) : row?.lastSyncedAt != null ? (
            <span className="block truncate">
              {t.emailClient.sync.last_synced}{" "}
              {dayjs(row.lastSyncedAt).fromNow()}
            </span>
          ) : (
            t.emailClient.sync.never_synced
          )}
        </div>
      </div>
      {showProgress && progress !== null && (
        <Progress
          value={Math.min(
            100,
            Math.round((progress.processed / progress.total) * 100)
          )}
          className="mt-2 h-1.5"
          aria-label={t.emailClient.sync.progress}
        />
      )}
      {isReconnecting && (
        <p className="mt-1.5 text-xs text-muted-foreground">
          {t.emailClient.sync.reconnecting}
        </p>
      )}
    </div>
  )
}

export default EmailSyncPanel
