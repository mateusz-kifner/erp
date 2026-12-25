// S12 (step 6.4, plan §4.1) — the message list pane: sticky toolbar
// (mobile folder button + folder label/count + debounced search), rich
// rows (unread = bold + accent dot, gradient sender avatar, subject +
// paperclip, sender · snippet, date, amber starred flag), keyset
// infinite scroll with a "Load more" fallback, and the loading /
// error / empty states.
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
//   the page budget. Recorded as a limitation, not a bug.
// - Scroll is a plain overflow-y-auto div + onScroll near-bottom trigger
//   (chat precedent): Radix ScrollArea's viewport doesn't expose the
//   scroll events this needs.
// - Read-only stage: rows navigate only; seen/star toggles are S14.
import { useTranslation } from "@bluevoid/i18n"
import { useDebouncedValue } from "@mantine/hooks"
import { skipToken, useQuery } from "@tanstack/react-query"
import {
  IconAlertTriangle,
  IconMail,
  IconMenu,
  IconPaperclip,
  IconPencil,
  IconSearch,
  IconStarFilled,
} from "@tabler/icons-react"
import { useRef, useState } from "react"

import {
  Avatar,
  AvatarFallback,
} from "@/components/ui/Avatar"
import Button from "@/components/ui/Button"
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

const PAGE_SIZE = 50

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
}

function EmailListPane({
  mailbox,
  selectedMessageId,
  onSelect,
  onOpenSidebar,
  onCompose,
}: EmailListPaneProps) {
  const t = useTranslation()
  const [query, setQuery] = useState("")
  const [debouncedQuery] = useDebouncedValue(query, 300)
  const trimmedQuery = debouncedQuery.trim() || undefined

  const isStarred = mailbox === STARRED_MAILBOX

  // Shared with the sidebar (same query key => one cache entry).
  const { data: folderCounts } = trpc.emailMessage.folderCounts.useQuery(
    undefined,
    { refetchOnReconnect: false, refetchOnWindowFocus: false },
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
    isStarred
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
    },
  )

  const messages: EmailListItem[] = isStarred
    ? (starredQuery.data?.messages ?? [])
    : (listQuery.data?.pages.flatMap((page) => page.messages) ?? [])

  const isLoading = isStarred
    ? folderCounts === undefined || starredQuery.isLoading
    : listQuery.isLoading
  const isError = isStarred ? starredQuery.isError : listQuery.isError
  const refetch = () => {
    if (isStarred) void starredQuery.refetch()
    else void listQuery.refetch()
  }

  const total = isStarred
    ? messages.length
    : folderCounts?.find((c) => c.mailbox === mailbox)?.total

  // Infinite scroll: near the bottom -> next page (the button below is
  // the explicit fallback / a11y path).
  const scrollRef = useRef<HTMLDivElement>(null)
  const handleScroll = () => {
    const el = scrollRef.current
    if (!el || isStarred) return
    if (
      el.scrollHeight - el.scrollTop - el.clientHeight < 120 &&
      listQuery.hasNextPage &&
      !listQuery.isFetchingNextPage
    ) {
      void listQuery.fetchNextPage()
    }
  }

  const emptyLabel = isStarred
    ? t.emailClient.list.empty_starred
    : trimmedQuery
      ? t.emailClient.list.empty_search
      : t.emailClient.list.empty

  return (
    <div className="flex h-full w-full flex-col border-r bg-background">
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
        <div className="relative ml-auto w-full max-w-56">
          <IconSearch className="absolute top-1/2 left-2.5 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t.emailClient.list.search_placeholder}
            aria-label={t.search}
            className="h-9 rounded-full pr-3 pl-8"
          />
        </div>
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
            {messages.map((message) => {
              const selected = message.id === selectedMessageId
              return (
                <li key={message.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(message.id)}
                    aria-current={selected ? "true" : undefined}
                    className={cn(
                      "flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-accent/60",
                      selected && "bg-accent hover:bg-accent",
                    )}
                  >
                    <span
                      className="flex w-2 shrink-0 justify-center pt-2"
                      aria-hidden
                    >
                      {!message.seen && (
                        <span className="h-2 w-2 rounded-full bg-[#E8590C]" />
                      )}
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
                            message.seen
                              ? "font-normal"
                              : "font-semibold text-foreground",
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
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatListDate(message.date)}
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
                </li>
              )
            })}
            {!isStarred && listQuery.hasNextPage && (
              <li className="flex justify-center p-3">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={listQuery.isFetchingNextPage}
                  onClick={() => void listQuery.fetchNextPage()}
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
    queryKey: ["emailMessage", "starredFanout", mailboxes.join(","), query ?? ""],
    queryFn: async (): Promise<{ messages: EmailListItem[]; hasMore: boolean }> => {
      const pages = await Promise.all(
        mailboxes.map((mailbox) =>
          // tRPC v11 utils: `fetch` (not the v10-era `fetchQuery`) —
          // cache-aware fetch of one folder's starred page.
          utils.emailMessage.list.fetch({
            mailbox,
            starred: true,
            limit: PAGE_SIZE,
            query,
          }),
        ),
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