// Conversation thread pane (step 4 stage C) — design §7.2 "Thread
// pane": messages in a scroll area (auto-scroll to bottom on new events
// when already near bottom), sender name + time + body, own messages
// right-aligned, "load more" on the top (beforeId cursor), optimistic
// send with the 429 path, Skeleton while history loads.
//
// Recorded deviations (design left these to the implementation):
// - The message scroller is a plain `overflow-y-auto` div, not the
//   app-local `ScrollArea` primitive: the thread needs programmatic
//   scroll control (auto-scroll, load-more anchoring, near-bottom
//   detection) and the app's ScrollArea wrapper does not expose its
//   radix viewport ref. Functionally equivalent.
// - The thread state lives in the react-query cache under
//   `chatThreadKey(conversationId)` (./chatThreadStore.ts) with
//   `staleTime: 0` — every mount refetches the latest page and merges
//   (older loaded pages + in-flight pendings survive), which keeps a
//   reopened thread exact without a client-side resume cursor (the SSE
//   resume covers the mounted case; the remount refetch covers the
//   unmounted gap — design §4 eventual-consistency note).
// - Send failure (incl. the rate limiter's TOO_MANY_REQUESTS / 429):
//   the optimistic bubble is removed (the server inserted nothing —
//   stage-B proof 4), the server message is surfaced via toast, and the
//   draft is restored only if the user has not typed since.
// - Data access (tRPC 11.37.2, verified against the installed dist):
//   `useUtils()` exposes NO `queryClient` in this version, so cache
//   reads/writes go through `useQueryClient()` (the app's established
//   pattern); the one-shot page fetches use the typed
//   `utils.chat.messages.list.fetch` procedure helper (`useUtils().client`
//   is the UNTYPED client here — its `.query` resolves to `unknown`),
//   and the send goes through the `chat.messages.send` mutation hook.
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useTranslation } from "@bluevoid/i18n"
import { IconArrowLeft, IconLoader2, IconUsers } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { useLayoutEffect, useRef, useState } from "react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/Avatar"
import Button from "@/components/ui/Button"
import RefetchButton from "@/components/ui/RefetchButton"
import { Skeleton } from "@/components/ui/Skeleton"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

import type { ChatConversationListEntry, ChatThreadState } from "./chatTypes"
import {
  CHAT_THREAD_PAGE_SIZE,
  addPending,
  chatThreadKey,
  mergeLatestPage,
  prependOlderPage,
  reconcileMessage,
  removePending,
} from "./chatThreadStore"
import ChatComposer from "./ChatComposer"
import MessageItem from "./MessageItem"

/** Distance (px) from the bottom that still counts as "near bottom". */
const NEAR_BOTTOM_PX = 120

interface ConversationThreadProps {
  conversationId: number
  /** The conversations.list entry for this thread (undefined while the list loads). */
  conversation: ChatConversationListEntry | undefined
  /** The list query is still loading — header shows a skeleton. */
  conversationsLoading: boolean
  currentUserId: string | null
  isOnline: (userId: string) => boolean
  /** Mobile only: back button to the list route. */
  onBack?: () => void
}

function ConversationThread({
  conversationId,
  conversation,
  conversationsLoading,
  currentUserId,
  isOnline,
  onBack,
}: ConversationThreadProps) {
  const t = useTranslation()
  const utils = trpc.useUtils()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  // The send mutation hook (typed input/output; the imperative send
  // path — `useUtils().client.mutation` — is the untyped client here).
  const sendMutation = trpc.chat.messages.send.useMutation()

  const scrollRef = useRef<HTMLDivElement>(null)
  const nearBottomRef = useRef(true)
  /** scrollHeight anchor for the load-more prepend (restored after render). */
  const anchorRef = useRef<number | null>(null)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [draft, setDraft] = useState("")

  const threadKey = chatThreadKey(conversationId)

  const {
    data: thread,
    isLoading,
    error,
  } = useQuery({
    queryKey: threadKey,
    queryFn: async () => {
      const prev = queryClient.getQueryData<ChatThreadState>(threadKey)
      const page = await utils.chat.messages.list.fetch(
        { conversationId, limit: CHAT_THREAD_PAGE_SIZE },
        { staleTime: 0 }
      )
      return mergeLatestPage(prev, page)
    },
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  })

  // Scroll management (design §7.2: auto-scroll on new events when
  // already near bottom; load-more keeps the reading position).
  // The scroller opts out of the browser's scroll anchoring
  // (`overflow-anchor: none`, see the scroller div below): when older
  // messages are prepended, native anchoring already shifts scrollTop to
  // keep the viewport steady, so the manual anchor restore in the
  // layout effect below would compensate a SECOND time and the viewport
  // would jump ~2× the prepended height (measured: scrollTop 20 → 2494
  // instead of 1257 for a 1237px prepend). With anchoring off, the
  // manual restore is the only compensation.
  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    nearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
  }

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (anchorRef.current !== null) {
      el.scrollTop += el.scrollHeight - anchorRef.current
      anchorRef.current = null
      return
    }
    if (nearBottomRef.current) {
      el.scrollTop = el.scrollHeight
    }
  }, [thread?.items])

  const handleLoadMore = async () => {
    const state = queryClient.getQueryData<ChatThreadState>(threadKey)
    if (!state?.oldestId || isLoadingMore) return
    const el = scrollRef.current
    if (el) anchorRef.current = el.scrollHeight
    setIsLoadingMore(true)
    try {
      const page = await utils.chat.messages.list.fetch(
        {
          conversationId,
          beforeId: state.oldestId,
          limit: CHAT_THREAD_PAGE_SIZE,
        },
        { staleTime: 0 }
      )
      queryClient.setQueryData(
        threadKey,
        (prev: ChatThreadState | undefined) =>
          prev ? prependOlderPage(prev, page) : prev
      )
    } catch {
      anchorRef.current = null
    } finally {
      setIsLoadingMore(false)
    }
  }

  // Optimistic send (design §7.2): insert a pending bubble, send, then
  // reconcile by id when the echo (or the mutation result) arrives —
  // delivery is at-least-once and the sender gets their own echo, so
  // both paths converge through reconcileMessage.
  const handleSend = async () => {
    const body = draft.trim()
    if (!body || !currentUserId) return

    let pendingKey = ""
    queryClient.setQueryData(threadKey, (prev: ChatThreadState | undefined) => {
      if (!prev) return prev
      const result = addPending(prev, currentUserId, body)
      pendingKey = result.pendingKey
      return result.state
    })
    setDraft("")

    try {
      const message = await sendMutation.mutateAsync({
        conversationId,
        body,
      })
      queryClient.setQueryData(
        threadKey,
        (prev: ChatThreadState | undefined) =>
          prev ? reconcileMessage(prev, message, pendingKey) : prev
      )
    } catch (sendError) {
      // TOO_MANY_REQUESTS (429) and every other failure: the server
      // inserted nothing — drop the bubble, surface the server message,
      // restore the draft only if nothing was typed since.
      queryClient.setQueryData(
        threadKey,
        (prev: ChatThreadState | undefined) =>
          prev ? removePending(prev, pendingKey) : prev
      )
      toast.error(t.chat.error_send, {
        description: sendError instanceof Error ? sendError.message : undefined,
      })
      setDraft((current) => (current === "" ? body : current))
    }
  }

  // Header meta (design §7.2).
  const isGroup = conversation?.kind === "group"
  const counterpart =
    conversation?.participants.find((p) => p.id !== currentUserId) ??
    conversation?.participants[0]
  const onlineCount =
    conversation?.participants.filter((p) => isOnline(p.id)).length ?? 0
  const senderNameById = new Map(
    (conversation?.participants ?? []).map((p) => [p.id, p.name ?? p.id])
  )

  const handleBack = onBack ?? (() => void navigate({ to: "/erp/chat" }))

  const isError = error !== undefined && error !== null
  const isForbidden =
    isError &&
    (error as { data?: { code?: string } }).data?.code === "FORBIDDEN"

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 border-b p-3">
        {onBack && (
          <Button
            size="icon"
            variant="ghost"
            onClick={handleBack}
            aria-label={t.chat.back}
            className="md:hidden"
          >
            <IconArrowLeft />
          </Button>
        )}
        {conversation ? (
          <>
            <div className="relative shrink-0">
              {isGroup ? (
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                  <IconUsers className="h-5 w-5 text-muted-foreground" />
                </div>
              ) : (
                <Avatar className="h-10 w-10">
                  {counterpart?.image ? (
                    <AvatarImage src={counterpart.image} alt="" />
                  ) : null}
                  <AvatarFallback>
                    {(counterpart?.name ?? "?")
                      .trim()
                      .charAt(0)
                      .toUpperCase() || "?"}
                  </AvatarFallback>
                </Avatar>
              )}
            </div>
            <div className="min-w-0">
              <div className="truncate font-medium">
                {isGroup
                  ? (conversation.title ?? "?")
                  : (counterpart?.name ?? counterpart?.id ?? "?")}
              </div>
              {!isGroup && counterpart && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "h-2 w-2 rounded-full",
                      isOnline(counterpart.id)
                        ? "bg-green-500"
                        : "bg-muted-foreground/40"
                    )}
                  />
                  {isOnline(counterpart.id) ? t.chat.online : t.chat.offline}
                </div>
              )}
              {isGroup && onlineCount > 0 && (
                <div className="text-xs text-green-600 dark:text-green-500">
                  {onlineCount} {t.chat.online}
                </div>
              )}
            </div>
          </>
        ) : conversationsLoading ? (
          <div className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-full" />
            <Skeleton className="h-4 w-32" />
          </div>
        ) : (
          <div className="font-medium text-muted-foreground">
            {t.chat.unavailable}
          </div>
        )}
      </div>

      {/* Messages */}
      {isForbidden ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-muted-foreground">{t.chat.unavailable}</p>
          <Button variant="outline" size="sm" onClick={handleBack}>
            {t.chat.title}
          </Button>
        </div>
      ) : isError ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-muted-foreground">
            {(error as Error).message}
          </p>
          <RefetchButton
            aria-label={t.chat.retry}
            onClick={() =>
              void queryClient.invalidateQueries({ queryKey: threadKey })
            }
          />
        </div>
      ) : isLoading && !thread ? (
        <div className="flex flex-1 flex-col gap-3 p-4">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton
              key={index}
              className={cn(
                "h-12",
                index % 2 === 0 ? "mr-auto w-2/3" : "ml-auto w-1/2"
              )}
            />
          ))}
        </div>
      ) : (
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto p-4"
          style={{ overflowAnchor: "none" }}
        >
          {thread?.hasMore && (
            <div className="mb-3 flex justify-center">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleLoadMore()}
                disabled={isLoadingMore}
              >
                {isLoadingMore && (
                  <IconLoader2 className="h-4 w-4 animate-spin" />
                )}
                {t.chat.load_more}
              </Button>
            </div>
          )}
          <div className="flex flex-col gap-2">
            {(thread?.items ?? []).map((item) => (
              <MessageItem
                key={item.key}
                item={item}
                isOwn={item.senderId === currentUserId}
                showSenderName={isGroup ?? false}
                senderName={senderNameById.get(item.senderId) ?? item.senderId}
              />
            ))}
          </div>
        </div>
      )}

      {/* Composer */}
      {!isForbidden && !isError && (
        <ChatComposer
          value={draft}
          onChange={setDraft}
          onSend={() => void handleSend()}
          disabled={isLoading || !thread}
        />
      )}
    </div>
  )
}

export default ConversationThread
