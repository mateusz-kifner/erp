// EmailBulkBar.tsx — step 6.4 S14 (plan §7 row S14 "bulk bar"): the
// floating action bar over the list pane while rows are checkbox-selected.
// ONE code path: every button (and the Move to… menu) calls the page's
// `useEmailBulkAction` runner with the selected ids — the same mutation
// the e/s/# shortcuts and (per the recorded decision) the row hover
// actions use; reconciliation is the runner's invalidation.
//
// Recorded decisions:
// - "Archive" is the move op with mailbox "Archive" (the S3 op set is
//   seen/unseen/star/unstar/trash/move — there is no archive op; the
//   runner's strict union carries the mailbox exactly for move).
// - Move to… lists every counted folder EXCEPT the current one and the
//   Starred virtual folder (a move target must be a real folder).
// - Counts render as badge number + static noun (the i18n dictionary has
//   no interpolation — the recorded rule).
// - The bar is a role="toolbar" strip anchored to the list pane's bottom
//   (the page positions it; this component only renders when
//   selectedCount > 0 — the page gates the mount so animate-show plays
//   on appear).
import { useTranslation } from "@bluevoid/i18n"
import type { BulkActionOp } from "@bluevoid/email-message"
import {
  IconArchive,
  IconChevronDown,
  IconMail,
  IconMailOpened,
  IconStar,
  IconStarOff,
  IconTrash,
  IconX,
} from "@tabler/icons-react"

import Button from "@/components/ui/Button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu"
import { trpc } from "@/lib/trpc"

import { STARRED_MAILBOX, systemFolderLabel } from "./EmailSidebar"

interface EmailBulkBarProps {
  selectedCount: number
  /** The list pane's folder — excluded from Move to…. */
  currentMailbox: string
  /** The runner (./useEmailActions via the page); mailbox is required
   *  for the move op only — the bar passes it for move/archive. */
  onAction: (op: BulkActionOp, mailbox?: string) => void
  onClear: () => void
}

function EmailBulkBar({
  selectedCount,
  currentMailbox,
  onAction,
  onClear,
}: EmailBulkBarProps) {
  const t = useTranslation()

  // Shared cache entry with the sidebar/list (same key + options).
  const { data: folderCounts } = trpc.emailMessage.folderCounts.useQuery(
    undefined,
    { refetchOnReconnect: false, refetchOnWindowFocus: false }
  )

  const moveTargets = (folderCounts ?? [])
    .map((c) => c.mailbox)
    .filter(
      (m): m is string =>
        typeof m === "string" &&
        m.length > 0 &&
        m !== currentMailbox &&
        m !== STARRED_MAILBOX
    )
    .sort((a, b) => a.localeCompare(b))

  if (selectedCount === 0) return null

  return (
    <div
      role="toolbar"
      aria-label={t.emailClient.bulk.toolbar}
      className="absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 animate-show items-center gap-0.5 rounded-lg border bg-background px-2 py-1.5 shadow-lg"
    >
      <span className="px-1.5 text-xs whitespace-nowrap text-muted-foreground">
        <span className="mr-1 rounded-full bg-[#E8590C] px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white">
          {selectedCount}
        </span>
        {t.emailClient.bulk.selected}
      </span>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label={t.emailClient.bulk.mark_read}
        title={t.emailClient.bulk.mark_read}
        onClick={() => onAction("seen")}
      >
        <IconMailOpened />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label={t.emailClient.bulk.mark_unread}
        title={t.emailClient.bulk.mark_unread}
        onClick={() => onAction("unseen")}
      >
        <IconMail />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label={t.emailClient.bulk.star}
        title={t.emailClient.bulk.star}
        onClick={() => onAction("star")}
      >
        <IconStar />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label={t.emailClient.bulk.unstar}
        title={t.emailClient.bulk.unstar}
        onClick={() => onAction("unstar")}
      >
        <IconStarOff />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label={t.emailClient.bulk.archive}
        title={t.emailClient.bulk.archive}
        onClick={() => onAction("move", "Archive")}
      >
        <IconArchive />
      </Button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label={t.emailClient.bulk.trash}
        title={t.emailClient.bulk.trash}
        onClick={() => onAction("trash")}
      >
        <IconTrash />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 gap-1"
            aria-label={t.emailClient.bulk.move_to}
            title={t.emailClient.bulk.move_to}
          >
            <span className="max-w-24 truncate text-xs">
              {t.emailClient.bulk.move_to}
            </span>
            <IconChevronDown className="h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-44">
          {moveTargets.map((folder) => (
            <DropdownMenuItem
              key={folder}
              onClick={() => onAction("move", folder)}
            >
              {systemFolderLabel(t, folder) ?? folder}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8"
        aria-label={t.emailClient.bulk.clear_selection}
        title={t.emailClient.bulk.clear_selection}
        onClick={onClear}
      >
        <IconX />
      </Button>
    </div>
  )
}

export default EmailBulkBar
