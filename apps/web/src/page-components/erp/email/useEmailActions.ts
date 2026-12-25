// useEmailActions.ts — the flag/bulk mutation seams for the S14 GUI
// (step 6.4, plan §7 row S14 "bulk bar … star/unread toggles").
//
// RECONCILIATION CONTRACT (the S3 handoff, verbatim): the bulk mutation
// returns `{updated}` ONLY — "reconcile by invalidation/refetch (the S2
// read API lists the flags)". Every action here therefore ends with
// `utils.emailMessage.invalidate()` — the router-prefix match covers
// list, listThreads, folderCounts, getMessage AND the Starred fan-out's
// view-owned custom key (all start with ["emailMessage"] — the S13
// closeCompose precedent: extend that prefix, don't replace it). The
// counts (§6.3) land with the same refetch; no hand-computed cache
// surgery across the three cache shapes (infinite list, infinite
// listThreads, fan-out) — recorded decision: the local DB refetch is
// immediate, and the kickoff frames reconciliation as invalidation.
//
// The best-effort IMAP STORE/MOVE counterpart rides the S3 serverOps
// seam server-side (failures never fail the mutation); the UI only ever
// sees the DB outcome (§0: the database is the client's store).
import { toast } from "sonner"

import { useTranslation } from "@bluevoid/i18n"
import type { BulkActionOp } from "@bluevoid/email-message"

import { trpc } from "@/lib/trpc"

/**
 * The bulk-action runner — ONE code path for the bulk bar, the row hover
 * actions and the `e`/`s`/`#` shortcuts (the S3 handoff: the bar's
 * "Move to…" must send `{op:"move", ids, mailbox}`; mailbox is required
 * exactly for move — the strict discriminated union fails fast).
 */
export function useEmailBulkAction() {
  const t = useTranslation()
  const utils = trpc.useUtils()

  const mutation = trpc.emailMessage.bulkAction.useMutation({
    onSuccess: () => {
      // The S3 reconciliation contract: counts + rows refetch together.
      void utils.emailMessage.invalidate()
    },
    onError: () => {
      // A failure the user would hit: one toast, no silent state.
      toast.error(t.emailClient.bulk.action_failed)
    },
  })

  const run = (op: BulkActionOp, ids: number[], mailbox?: string) => {
    if (ids.length === 0) return
    // The strict union: `mailbox` exists ONLY on the move variant —
    // build the input per variant so TS accepts the discriminated shape.
    if (op === "move") {
      if (mailbox === undefined) return
      mutation.mutate({ op, ids, mailbox })
    } else {
      mutation.mutate({ op, ids })
    }
  }

  return { run, isPending: mutation.isPending }
}

/**
 * The single-message flag toggles (setSeen/setStarred — the S3
 * procedures; the reading-pane buttons and any future row-level toggle).
 * Same invalidation reconciliation as the bulk runner.
 */
export function useEmailFlagToggles() {
  const utils = trpc.useUtils()

  const setSeen = trpc.emailMessage.setSeen.useMutation({
    onSuccess: () => {
      void utils.emailMessage.invalidate()
    },
  })
  const setStarred = trpc.emailMessage.setStarred.useMutation({
    onSuccess: () => {
      void utils.emailMessage.invalidate()
    },
  })

  return {
    setSeen: (id: number, seen: boolean) => setSeen.mutate({ id, seen }),
    setStarred: (id: number, starred: boolean) =>
      setStarred.mutate({ id, starred }),
    isPending: setSeen.isPending || setStarred.isPending,
  }
}
