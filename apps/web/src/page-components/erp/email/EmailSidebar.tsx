// S12 (step 6.4, plan §4.1/§4.2) — the client's folder sidebar: the six
// fixed system folders (INBOX + the Starred virtual folder + Sent /
// Drafts / Archive / Trash) plus every OTHER folder the sync has
// surfaced, listed under an "Other folders" divider straight from
// `emailMessage.folderCounts` (plan §0: the database is the client's
// store — the live IMAP LIST tree the legacy EmailFolderTree rendered is
// retired from this surface; the procedures behind it stay mounted).
//
// Recorded decisions:
// - "Starred" is a RESERVED mailbox segment value (dash-safe, so it
//   survives the route's `/` -> `-` encoding): the list pane fans the
//   starred filter out across the counted folders.
// - Unread badges skip Drafts (read state is meaningless for your own
//   drafts — the S1b seed comment) and Starred (a cross-folder virtual
//   view has no single unread count).
// - folderCounts/list scoping is the caller's ASSIGNED credentials (the
//   backend contract), not the selected account — with one credential
//   per demo user that is clean; a backend follow-up records the gap.
import { useTranslation, type TranslationDictionary } from "@bluevoid/i18n"
import {
  IconAlertTriangle,
  IconArchive,
  IconBriefcase,
  IconFolder,
  IconInbox,
  IconSend,
  IconStarFilled,
  IconTrash,
} from "@tabler/icons-react"

import { Skeleton } from "@/components/ui/Skeleton"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

import EmailSyncPanel from "./EmailSyncPanel"

/** The Starred virtual folder's reserved route segment value. */
export const STARRED_MAILBOX = "Starred"

/** Fixed system folders, in display order (plan §4.1 diagram order). */
export const SYSTEM_FOLDERS = [
  "INBOX",
  STARRED_MAILBOX,
  "Sent",
  "Drafts",
  "Archive",
  "Trash",
] as const

export type SystemFolder = (typeof SYSTEM_FOLDERS)[number]

const FOLDER_ICONS: Record<string, typeof IconInbox> = {
  INBOX: IconInbox,
  [STARRED_MAILBOX]: IconStarFilled,
  Sent: IconSend,
  Drafts: IconBriefcase,
  Archive: IconArchive,
  Trash: IconTrash,
}

/**
 * Localized label for a fixed system folder; `null` for anything else
 * (synced IMAP paths render their raw name). Shared with the list pane's
 * toolbar.
 */
export function systemFolderLabel(
  t: TranslationDictionary,
  mailbox: string
): string | null {
  switch (mailbox) {
    case "INBOX":
      return t.emailClient.folders.inbox
    case STARRED_MAILBOX:
      return t.emailClient.folders.starred
    case "Sent":
      return t.emailClient.folders.sent
    case "Drafts":
      return t.emailClient.folders.drafts
    case "Archive":
      return t.emailClient.folders.archive
    case "Trash":
      return t.emailClient.folders.trash
    default:
      return null
  }
}

interface EmailSidebarProps {
  /** The selected mailbox (a real folder name or STARRED_MAILBOX). */
  mailbox: string
  onNavigate: (mailbox: string) => void
  className?: string
  // ---- S14: the sync panel's inputs (the page owns the events mount) ----
  /** The selected account's credential id (sync + syncStatus scoping). */
  credentialId: number
  /** SSE connection pieces (./useEmailEvents). */
  isReconnecting: boolean
  progress: { processed: number; total: number } | null
}

function EmailSidebar({
  mailbox,
  onNavigate,
  className,
  credentialId,
  isReconnecting,
  progress,
}: EmailSidebarProps) {
  const t = useTranslation()
  const {
    data: folderCounts,
    isLoading,
    isError,
    refetch,
  } = trpc.emailMessage.folderCounts.useQuery(undefined, {
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })

  const countFor = (folder: string) =>
    folderCounts?.find((c) => c.mailbox === folder)

  // Synced IMAP paths beyond the fixed six, under the divider.
  const otherFolders = (folderCounts ?? [])
    .map((c) => c.mailbox)
    .filter(
      (m): m is string =>
        typeof m === "string" && !SYSTEM_FOLDERS.includes(m as SystemFolder)
    )
    .sort((a, b) => a.localeCompare(b))

  const row = (
    key: string,
    label: string,
    Icon: typeof IconInbox,
    unread: number | undefined,
    showBadge: boolean
  ) => {
    const active = mailbox === key
    return (
      <button
        type="button"
        key={key}
        onClick={() => onNavigate(key)}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-black/5 dark:hover:bg-white/10",
          active && "bg-black/10 font-medium dark:bg-white/10"
        )}
      >
        <Icon
          className={cn(
            "h-4.5 w-4.5 shrink-0 text-muted-foreground",
            active && "text-foreground"
          )}
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {showBadge && unread !== undefined && unread > 0 && (
          <span className="ml-auto shrink-0 rounded-full bg-[#E8590C] px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
    )
  }

  return (
    <div
      className={cn(
        "flex h-full w-60 shrink-0 flex-col border-r bg-background",
        className
      )}
    >
      {/* S14: the sync section for the CURRENT mailbox — hidden for the
          Starred virtual folder (no single state row to track). */}
      {mailbox !== STARRED_MAILBOX && (
        <EmailSyncPanel
          credentialId={credentialId}
          mailbox={mailbox}
          isReconnecting={isReconnecting}
          progress={progress}
        />
      )}
      <div className="flex-1 overflow-y-auto p-2">
        {isLoading ? (
          <div className="flex flex-col gap-1 p-1" aria-busy>
            {SYSTEM_FOLDERS.map((folder) => (
              <div key={folder} className="flex items-center gap-3 px-2 py-2">
                <Skeleton className="h-4.5 w-4.5 rounded-md" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="flex flex-col items-center gap-2 p-4 text-center">
            <IconAlertTriangle className="h-5 w-5 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">{t.loading}</p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="text-sm font-medium text-[#E8590C] hover:underline"
            >
              {t.emailClient.list.retry}
            </button>
          </div>
        ) : (
          <>
            <nav aria-label={t.emailClient.folders.other}>
              {SYSTEM_FOLDERS.map((folder) => {
                const Icon = FOLDER_ICONS[folder] ?? IconFolder
                const showBadge =
                  folder !== "Drafts" && folder !== STARRED_MAILBOX
                return row(
                  folder,
                  systemFolderLabel(t, folder) ?? folder,
                  Icon,
                  countFor(folder)?.unread,
                  showBadge
                )
              })}
            </nav>
            {otherFolders.length > 0 && (
              <>
                <div className="mt-3 mb-1 px-3 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                  {t.emailClient.folders.other}
                </div>
                <nav aria-label={t.emailClient.folders.other}>
                  {otherFolders.map((folder) =>
                    row(
                      folder,
                      folder,
                      IconFolder,
                      countFor(folder)?.unread,
                      true
                    )
                  )}
                </nav>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default EmailSidebar
