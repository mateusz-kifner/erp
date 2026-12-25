// S12 (step 6.4, plan §4.1) — the message list pane: sticky toolbar
// (mobile folder button + folder label/count + debounced search), rich
// rows (unread = bold + accent dot, gradient sender avatar, subject +
// paperclip, sender · snippet, date, amber starred flag), keyset
// infinite scroll with a "Load more" fallback, and the loading /
// error / empty states.
//
// S14 (step 6.4, plan §7 row S14) ADDS the interaction layer on top:
// checkbox selection (the page owns the selection state — range-select
// rides the shift-key event), a roving-tabindex keyboard cursor, hover
// row actions (star / archive / trash — all through the page's bulk
// runner), the threaded-view toggle (localStorage-persisted, default
// OFF so S12's flat list stays the baseline; Starred forces flat), the
// "/" search focus (the page's ref), and the new-mail pill (role=status,
// click scrolls to top + consumes the counter).
//
// Recorded decisions:
// - Search is per-folder: the debounced (300ms) term goes into
//   `emailMessage.list`'s `query` param (the S2 backend filter), so
//   searching stays scoped to the selected folder — the §4.1 toolbar
//   diagram puts search here; the kickoff's exclusion list doesn't.
// - The Starred virtual folder is a CROSS-FOLDER fan-out: one custom
//   `useQuery` that fans `list {starred:true}` out over every folder
//   `folderCounts` reports, merges and re-sorts client-side (the same
//   date DESC NULLS LAST / id DESC order the API uses). No infinite
//   scroll here — the API has no cross-folder cursor; 50 per folder is
//   the page budget. Recorded as a limitation, not a bug. Starred also
//   FORCES the flat list (the threaded toggle is disabled there — the
//   fan-out has no thread grouping).
// - Scroll is a plain overflow-y-auto div + onScroll near-bottom trigger
//   (chat precedent): Radix ScrollArea's viewport doesn't expose the
//   scroll events this needs.
// - Threaded rows select the LATEST member's id only (recorded
//   limitation: a thread checkbox is a shortcut for "act on the
//   conversation's newest row"; S5's listThreads carries one row per
//   conversation by design).
// - The threaded preference lives in localStorage, synced in an effect
//   (TanStack Start SSR: a lazy initializer would read the client store
//   during SSR and mismatch — one flat-frame flash is the safe cost).
// - Rows keep BUTTON semantics (no listbox/option roles): each row
//   carries nested interactive children (checkbox, hover actions),
//   which option semantics forbid — the roving tabindex rides the row's
//   main button instead (recorded deviation).
import { useEffect, useRef, useState, type RefObject } from "react"
import { useTranslation } from "@bluevoid/i18n"
import type { BulkActionOp } from "@bluevoid/email-message"
import { useDebouncedValue } from "@mantine/hooks"
import { skipToken, useQuery } from "@tanstack/react-query"
import {
  IconAlertTriangle,
  IconArchive,
  IconMail,
  IconMenu,
  IconMessages,
  IconPaperclip,
  IconPencil,
  IconSearch,
  IconStar,
  IconStarFilled,
  IconTrash,
} from "@tabler/icons-react"

import { Avatar, AvatarFallback } from "@/components/ui/Avatar"
import Button from "@/components/ui/Button"
import { Checkbox } from "@/components/ui/Checkbox"
import { Input } from "@/components/ui/Input"
import { Skeleton } from "@/components/ui/Skeleton"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

import {
  EMAIL_AVATAR_GRADIENT,
  formatListDate,
  senderInitials,
  senderName,
} from "./emailDisplay"
import { STARRED_MAILBOX, systemFolderLabel } from "./EmailSidebar"

/**
 * Structural mirror of the service's `EmailListItem` — the
 * `@bluevoid/email-message` barrel doesn't export the interface, and
 * the fields are stable (S2's list column set).
 */
interface EmailListItem {
  id: number
  subject: string | null
  from: string | null
  to: string | null
  date: Date | null
  seen: boolean
  starred: boolean
  mailbox: string | null
  messageId: string | null
  messageUid: number | null
  threadKey: string | null
  snippet: string | null
  hasAttachment: boolean
}

/** What the pane reports upward per visible row (the page's j/k cursor
 *  and the s shortcut's star/unstar decision read this). */
export interface VisibleItem {
  id: number
  starred: boolean
}

const PAGE_SIZE = 50

/** The threaded-view preference's storage key (effect-synced, see header). */
const THREAD_VIEW_KEY = "bluevoid-email-threaded"

/** The API's ordering (date DESC NULLS LAST, id DESC) for the merge. */
function compareListOrder(a: EmailListItem, b: EmailListItem): number {
  const ad = a.date === null ? null : new Date(a.date).getTime()
  const bd = b.date === null ? null : new Date(b.date).getTime()
  if (ad === null && bd === null) return b.id - a.id
  if (ad === null) return 1
  if (bd === null) return -1
  if (ad !== bd) return bd - ad
  return b.id - a.id
}

interface EmailListPaneProps {
  mailbox: string
  selectedMessageId: number | null
  onSelect: (id: number) => void
  onOpenSidebar: () => void
  /** S13 (§4.4/§4.5): opens the compose overlay (toolbar button + the
   *  empty-state CTA). */
  onCompose: () => void
  // ---- S14 interaction props (state lives in ./EmailClientPage) ----
  /** The search input — the page's "/" shortcut focuses it. */
  searchInputRef: RefObject<HTMLInputElement | null>
  /** Reports the ordered visible rows (id + starred) after every render
   *  pass that changes them — the page's j/k, x and s read this. */
  onVisibleItemsChange: (items: readonly VisibleItem[]) => void
  /** The keyboard cursor (roving tabindex); null = no cursor. */
  cursorId: number | null
  /** The checkbox selection (ids). */
  selectedIds: readonly number[]
  /** Checkbox toggle; `shiftKey` = range from the page's anchor. */
  onToggleSelect: (id: number, shiftKey: boolean) => void
  /** Row hover actions — routed through the page's bulk runner. */
  onRowAction: (op: BulkActionOp, id: number, mailbox?: string) => void
  /** New-mail pill (the events API's counter; the page clears it). */
  newMailCount: number
  onNewMailConsumed: () => void
}

function EmailListPane({
  mailbox,
  selectedMessageId,
  onSelect,
  onOpenSidebar,
  onCompose,
  searchInputRef,
  onVisibleItemsChange,
  cursorId,
  selectedIds,
  onToggleSelect,
  onRowAction,
  newMailCount,
  onNewMailConsumed,
}: EmailListPaneProps) {
  const t = useTranslation()
  const [query, setQuery] = useState("")
  const [debouncedQuery] = useDebouncedValue(query, 300)
  const trimmedQuery = debouncedQuery.trim() || undefined

  const isStarred = mailbox === STARRED_MAILBOX

  // S14: threaded view (effect-synced localStorage — SSR-safe).
  const [threaded, setThreaded] = useState(false)
  useEffect(() => {
    try {
      if (localStorage.getItem(THREAD_VIEW_KEY) === "1") setThreaded(true)
    } catch {
      // Storage unavailable (private mode etc.) — flat list stands.
    }
  }, [])
  const useThreads = threaded && !isStarred
  const toggleThreaded = () => {
    setThreaded((prev) => {
      const next = !prev
      try {
        localStorage.setItem(THREAD_VIEW_KEY, next ? "1" : "0")
      } catch {
        // The toggle still works for this session.
      }
      return next
    })
  }

  // Shared with the sidebar (same query key => one cache entry).
  const { data: folderCounts } = trpc.emailMessage.folderCounts.useQuery(
    undefined,
    { refetchOnReconnect: false, refetchOnWindowFocus: false }
  )

  const utils = trpc.useUtils()

  // Starred fan-out (see the header comment). The key carries the folder
  // signature + the term so both changes re-run it; `enabled` keeps it
  // dormant on real folders. While folderCounts itself is still loading
  // the fan-out would resolve empty, so the pane stays in its loading
  // state until the counts land (see `isLoading` below).
  const mailboxSignature = (folderCounts ?? [])
    .map((c) => c.mailbox)
    .filter((m): m is string => typeof m === "string" && m.length > 0)
    .sort()
    .join(",")
  const starredQuery = useStarredFanout({
    enabled: isStarred,
    mailboxes: mailboxSignature.split(",").filter(Boolean),
    query: trimmedQuery,
    utils,
  })

  const listQuery = trpc.emailMessage.list.useInfiniteQuery(
    isStarred || useThreads
      ? skipToken
      : { mailbox, limit: PAGE_SIZE, query: trimmedQuery },
    {
      initialCursor: null,
      getNextPageParam: (lastPage) => {
        const last = lastPage.messages.at(-1)
        return lastPage.hasMore && last
          ? { id: last.id, date: last.date ?? null }
          : undefined
      },
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    }
  )

  // S14: the thread-grouped list (same input vocabulary + cursor shape —
  // the cursor targets the GROUP positions, the newest member of each).
  const threadsQuery = trpc.emailMessage.listThreads.useInfiniteQuery(
    useThreads ? { mailbox, limit: PAGE_SIZE, query: trimmedQuery } : skipToken,
    {
      initialCursor: null,
      getNextPageParam: (lastPage) => {
        const last = lastPage.threads.at(-1)?.latest
        return lastPage.hasMore && last
          ? { id: last.id, date: last.date ?? null }
          : undefined
      },
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    }
  )

  const threads = threadsQuery.data?.pages.flatMap((p) => p.threads) ?? []

  const messages: EmailListItem[] = isStarred
    ? (starredQuery.data?.messages ?? [])
    : useThreads
      ? threads.map((thread) => thread.latest)
      : (listQuery.data?.pages.flatMap((page) => page.messages) ?? [])

  const isLoading = isStarred
    ? folderCounts === undefined || starredQuery.isLoading
    : useThreads
      ? threadsQuery.isLoading
      : listQuery.isLoading
  const isError = isStarred
    ? starredQuery.isError
    : useThreads
      ? threadsQuery.isError
      : listQuery.isError
  const refetch = () => {
    if (isStarred) void starredQuery.refetch()
    else if (useThreads) void threadsQuery.refetch()
    else void listQuery.refetch()
  }

  const total = isStarred
    ? messages.length
    : folderCounts?.find((c) => c.mailbox === mailbox)?.total

  // Infinite scroll: near the bottom -> next page (the button below is
  // the explicit fallback / a11y path).
  const scrollRef = useRef<HTMLDivElement>(null)
  const hasNextPage = isStarred
    ? false
    : useThreads
      ? threadsQuery.hasNextPage
      : listQuery.hasNextPage
  const isFetchingNextPage = isStarred
    ? false
    : useThreads
      ? threadsQuery.isFetchingNextPage
      : listQuery.isFetchingNextPage
  const fetchNextPage = () => {
    if (useThreads) void threadsQuery.fetchNextPage()
    else void listQuery.fetchNextPage()
  }
  const handleScroll = () => {
    const el = scrollRef.current
    if (!el || isStarred) return
    if (
      el.scrollHeight - el.scrollTop - el.clientHeight < 120 &&
      hasNextPage &&
      !isFetchingNextPage
    ) {
      fetchNextPage()
    }
  }

  // S14: report the visible rows upward (the page's ref — a stable
  // callback, so this effect is the pane's only upward channel).
  useEffect(() => {
    onVisibleItemsChange(
      messages.map((m) => ({ id: m.id, starred: m.starred }))
    )
  }, [messages, onVisibleItemsChange])

  // S14: roving cursor — follow it with focus + scroll (j/k set the
  // cursor on the page; clicking a row sets it too, and re-focusing the
  // already-focused button is a no-op).
  const rowButtonRefs = useRef(new Map<number, HTMLButtonElement>())
  // The shift-key state of the last checkbox click (see renderRow).
  const shiftClickRef = useRef(false)
  useEffect(() => {
    if (cursorId === null) return
    const el = rowButtonRefs.current.get(cursorId)
    if (el === undefined) return
    el.scrollIntoView({ block: "nearest" })
    el.focus({ preventScroll: true })
  }, [cursorId])

  const selectedSet = new Set(selectedIds)

  const emptyLabel = isStarred
    ? t.emailClient.list.empty_starred
    : trimmedQuery
      ? t.emailClient.list.empty_search
      : t.emailClient.list.empty

  /** One row: checkbox slot + main button + hover action cluster.
   *  `threadCount` (threaded view) renders the conversation badge. */
  const renderRow = (
    message: EmailListItem,
    threadCount: number | undefined,
    index: number
  ) => {
    const selected = message.id === selectedMessageId
    const isSelected = selectedSet.has(message.id)
    const unread = useThreads
      ? threadCount !== undefined && threadUnread(message.id) > 0
      : !message.seen
    return (
      <li key={message.id} className="group relative">
        <div
          className={cn(
            "flex w-full items-start gap-2 px-2 py-2.5 transition-colors hover:bg-accent/60",
            isSelected && "bg-accent/40 hover:bg-accent/60"
          )}
        >
          {/* The installed Radix Checkbox's onCheckedChange carries NO
              event (single-arg signature), so the shift-key for range
              select is captured on the WRAPPER's click (capture phase —
              it fires before Radix's own click handling). */}
          <span
            className="flex w-6 shrink-0 justify-center pt-1.5"
            onClickCapture={(event) => {
              shiftClickRef.current = event.shiftKey
            }}
          >
            <Checkbox
              checked={isSelected}
              onCheckedChange={() =>
                onToggleSelect(message.id, shiftClickRef.current)
              }
              aria-label={t.emailClient.bulk.select_message}
            />
          </span>
          <button
            type="button"
            ref={(el) => {
              if (el === null) rowButtonRefs.current.delete(message.id)
              else rowButtonRefs.current.set(message.id, el)
            }}
            onClick={() => onSelect(message.id)}
            aria-current={selected ? "true" : undefined}
            // Roving tabindex: the cursor row owns the tab stop (the
            // first row stands in while no cursor exists).
            tabIndex={
              cursorId !== null
                ? message.id === cursorId
                  ? 0
                  : -1
                : index === 0
                  ? 0
                  : -1
            }
            className="flex min-w-0 flex-1 items-start gap-2.5 py-0.5 text-left"
          >
            <span className="flex w-2 shrink-0 justify-center pt-2" aria-hidden>
              {unread && <span className="h-2 w-2 rounded-full bg-[#E8590C]" />}
            </span>
            <Avatar className="h-9 w-9 shrink-0">
              <AvatarFallback
                className="text-xs font-semibold text-white"
                style={{ background: EMAIL_AVATAR_GRADIENT }}
              >
                {senderInitials(message.from)}
              </AvatarFallback>
            </Avatar>
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-2">
                <span
                  className={cn(
                    "min-w-0 truncate text-sm",
                    unread ? "font-semibold text-foreground" : "font-normal"
                  )}
                >
                  {message.subject || t.emailClient.list.no_subject}
                  {message.hasAttachment && (
                    <IconPaperclip
                      className="mb-0.5 ml-1 inline h-3.5 w-3.5 text-muted-foreground"
                      aria-label={t.emailClient.list.has_attachment}
                    />
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {threadCount !== undefined && threadCount > 1 && (
                    <span
                      className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] leading-none font-semibold text-muted-foreground"
                      aria-label={t.emailClient.thread.count}
                    >
                      {threadCount}
                    </span>
                  )}
                  <span className="text-xs text-muted-foreground">
                    {formatListDate(message.date)}
                  </span>
                </span>
              </span>
              <span className="mt-0.5 flex items-center gap-1.5">
                <span className="min-w-0 truncate text-xs text-muted-foreground">
                  {senderName(message.from)}
                  {message.snippet ? ` — ${message.snippet}` : ""}
                </span>
                {message.starred && (
                  <IconStarFilled
                    className="h-3.5 w-3.5 shrink-0 text-amber-400"
                    aria-label={t.emailClient.list.starred_flag}
                  />
                )}
              </span>
            </span>
          </button>
        </div>
        {/* Hover/focus action cluster (siblings of the main button —
            nested buttons are invalid). Star toggles; archive is the
            move op to Archive; trash is the trash op — all through the
            page's bulk runner. */}
        <span className="absolute top-1.5 right-2 flex items-center gap-0.5 rounded-md bg-background/95 p-0.5 opacity-0 shadow-sm transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            aria-label={
              message.starred
                ? t.emailClient.bulk.unstar
                : t.emailClient.bulk.star
            }
            title={
              message.starred
                ? t.emailClient.bulk.unstar
                : t.emailClient.bulk.star
            }
            onClick={() =>
              onRowAction(message.starred ? "unstar" : "star", message.id)
            }
          >
            {message.starred ? (
              <IconStarFilled className="h-4 w-4 text-amber-400" />
            ) : (
              <IconStar className="h-4 w-4" />
            )}
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            aria-label={t.emailClient.bulk.archive}
            title={t.emailClient.bulk.archive}
            onClick={() => onRowAction("move", message.id, "Archive")}
          >
            <IconArchive className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="h-7 w-7"
            aria-label={t.emailClient.bulk.trash}
            title={t.emailClient.bulk.trash}
            onClick={() => onRowAction("trash", message.id)}
          >
            <IconTrash className="h-4 w-4" />
          </Button>
        </span>
      </li>
    )
  }

  /** The threaded row's unread count (bold-dot source in thread mode). */
  const threadUnread = (id: number): number =>
    threads.find((thread) => thread.latest.id === id)?.unreadCount ?? 0

  return (
    <div className="relative flex h-full w-full flex-col border-r bg-background">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background p-2 md:px-3">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="shrink-0 md:hidden"
          onClick={onOpenSidebar}
          aria-label={t.emailClient.list.open_folders}
        >
          <IconMenu />
        </Button>
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold">
            {systemFolderLabel(t, mailbox) ?? mailbox}
          </h2>
          {total !== undefined && (
            <p className="text-xs text-muted-foreground">{total}</p>
          )}
        </div>
        <div className="relative ml-auto w-full max-w-48 md:max-w-56">
          <IconSearch className="absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchInputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.emailClient.list.search_placeholder}
            aria-label={t.search}
            className="h-9 rounded-full pr-3 pl-8"
          />
        </div>
        {/* S14: the threaded-view toggle (disabled on Starred — the
            fan-out has no grouping; see the header). */}
        <Button
          type="button"
          size="icon"
          variant={useThreads ? "secondary" : "outline"}
          className="h-9 w-9 shrink-0"
          aria-label={t.emailClient.thread.view}
          title={t.emailClient.thread.view}
          aria-pressed={useThreads}
          disabled={isStarred}
          onClick={toggleThreaded}
        >
          <IconMessages />
        </Button>
        <Button
          type="button"
          size="icon"
          variant="outline"
          className="h-9 w-9 shrink-0"
          aria-label={t.emailClient.compose.title_new}
          title={t.emailClient.compose.title_new}
          onClick={onCompose}
        >
          <IconPencil />
        </Button>
      </div>

      {/* S14: the new-mail pill (§4.7 announcement + scroll affordance).
          role="status" so the count change announces; the click consumes
          the counter and returns to the top (new rows land there via the
          events invalidations). */}
      {newMailCount > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center"
        >
          <button
            type="button"
            onClick={() => {
              scrollRef.current?.scrollTo({ top: 0, behavior: "smooth" })
              onNewMailConsumed()
            }}
            className="pointer-events-auto mt-2 flex items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-xs font-medium shadow-md transition-colors hover:bg-accent"
          >
            <span className="rounded-full bg-[#E8590C] px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white">
              {newMailCount}
            </span>
            {t.emailClient.list.new_mail}
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        {isLoading ? (
          <div className="flex flex-col gap-1 p-2" aria-busy>
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="flex items-center gap-3 px-2 py-2.5">
                <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="mt-1.5 h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : isError ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            <IconAlertTriangle className="h-6 w-6 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {t.emailClient.list.error}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={refetch}>
              {t.emailClient.list.retry}
            </Button>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
            {isStarred ? (
              <IconStarFilled className="h-6 w-6 text-muted-foreground" />
            ) : trimmedQuery ? (
              <IconSearch className="h-6 w-6 text-muted-foreground" />
            ) : (
              <IconMail className="h-6 w-6 text-muted-foreground" />
            )}
            <p className="text-sm text-muted-foreground">{emptyLabel}</p>
            {/* §4.5: the per-folder empty state carries the compose CTA
                (the Starred virtual folder and search results don't). */}
            {!isStarred && !trimmedQuery && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onCompose}
              >
                {t.emailClient.compose.title_new}
              </Button>
            )}
          </div>
        ) : (
          <ul>
            {useThreads
              ? threads.map((thread, index) =>
                  renderRow(thread.latest, thread.messageCount, index)
                )
              : messages.map((message, index) =>
                  renderRow(message, undefined, index)
                )}
            {!isStarred && hasNextPage && (
              <li className="flex justify-center p-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isFetchingNextPage}
                  onClick={fetchNextPage}
                >
                  {t.emailClient.list.load_more}
                </Button>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}

/**
 * The Starred fan-out as a hook of its own (see the component header).
 * Takes the resolved mailbox list so the query key stays a plain string
 * signature.
 */
function useStarredFanout({
  enabled,
  mailboxes,
  query,
  utils,
}: {
  enabled: boolean
  mailboxes: string[]
  query: string | undefined
  utils: ReturnType<typeof trpc.useUtils>
}) {
  // A plain react-query useQuery over a CUSTOM key (not a tRPC-managed
  // one): the fan-out is a client-side merge of N list fetches, so the
  // cache entry belongs to the view, not to a single procedure.
  return useQuery({
    queryKey: [
      "emailMessage",
      "starredFanout",
      mailboxes.join(","),
      query ?? "",
    ],
    queryFn: async (): Promise<{
      messages: EmailListItem[]
      hasMore: boolean
    }> => {
      const pages = await Promise.all(
        mailboxes.map((mailbox) =>
          // tRPC v11 utils: `fetch` (not the v10-era `fetchQuery`) —
          // cache-aware fetch of one folder's starred page.
          utils.emailMessage.list.fetch({
            mailbox,
            starred: true,
            limit: PAGE_SIZE,
            query,
          })
        )
      )
      const messages = pages.flatMap((page) => page.messages)
      messages.sort(compareListOrder)
      return { messages, hasMore: false }
    },
    enabled,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
}

export default EmailListPane
