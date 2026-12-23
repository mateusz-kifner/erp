// Conversation list pane (step 4 stage C) — design §7.2 "List pane":
// conversations sorted by last activity (the router sorts — design
// §2.4), row = avatar(s) + title/DM counterpart name + online dot
// (presence map) + last-message preview + time.
//
// Presence overlay (design §2.1/§7.2): the server's presence map only
// ever carries OTHERS (design §5.3), so a DM row dots on its
// counterpart; a group row shows an "N online" badge when any
// participant is live. New-DM affordance (design §7.2): the user picker
// lives in ./NewConversationDialog (Command-based, over the employee
// list via `user.simpleSearch` — the established picker pattern).
import { useTranslation } from "@bluevoid/i18n"
import {
  IconMessageCircle2,
  IconMessagePlus,
  IconUsers,
} from "@tabler/icons-react"
import { cn } from "@/utils/cn"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/Avatar"
import Button from "@/components/ui/Button"
import { Skeleton } from "@/components/ui/Skeleton"

import type { ChatConversationListEntry } from "./chatTypes"
import { formatChatTime } from "./chatTime"

interface ConversationListProps {
  conversations: ChatConversationListEntry[] | undefined
  isLoading: boolean
  currentUserId: string | null
  isOnline: (userId: string) => boolean
  selectedConversationId: number | null
  onSelect: (conversationId: number) => void
  onNewConversation: () => void
  isReconnecting: boolean
}

function initialsOf(name: string | null): string {
  const trimmed = name?.trim()
  if (!trimmed) return "?"
  return trimmed.charAt(0).toUpperCase()
}

function PersonAvatar({
  participant,
}: {
  participant: { name: string | null; image: string | null } | undefined
}) {
  return (
    <Avatar className="h-10 w-10">
      {participant?.image ? (
        <AvatarImage src={participant.image} alt="" />
      ) : null}
      <AvatarFallback>{initialsOf(participant?.name ?? null)}</AvatarFallback>
    </Avatar>
  )
}

function PresenceDot({ online }: { online: boolean }) {
  if (!online) return null
  return (
    <span
      aria-hidden
      className="absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-background bg-green-500"
    />
  )
}

function ConversationRow({
  conversation,
  currentUserId,
  isOnline,
  selected,
  onSelect,
  todayLabel,
  onlineLabel,
}: {
  conversation: ChatConversationListEntry
  currentUserId: string | null
  isOnline: (userId: string) => boolean
  selected: boolean
  onSelect: (conversationId: number) => void
  todayLabel: string
  onlineLabel: string
}) {
  const counterpart =
    conversation.participants.find((p) => p.id !== currentUserId) ??
    conversation.participants[0]
  const onlineCount = conversation.participants.filter((p) =>
    isOnline(p.id)
  ).length

  return (
    <button
      type="button"
      onClick={() => onSelect(conversation.id)}
      className={cn(
        "flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors hover:bg-accent hover:text-accent-foreground",
        selected && "bg-accent text-accent-foreground"
      )}
    >
      <div className="relative shrink-0">
        {conversation.kind === "group" ? (
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
            <IconUsers className="h-5 w-5 text-muted-foreground" />
          </div>
        ) : (
          <div className="relative">
            <PersonAvatar participant={counterpart} />
            <PresenceDot online={isOnline(counterpart?.id ?? "")} />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-medium">
            {conversation.kind === "group"
              ? (conversation.title ?? "?")
              : (counterpart?.name ?? counterpart?.id ?? "?")}
          </span>
          {conversation.lastMessage && (
            <span className="shrink-0 text-xs text-muted-foreground">
              {formatChatTime(conversation.lastMessage.createdAt, todayLabel)}
            </span>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-xs text-muted-foreground">
            {conversation.lastMessage?.body ?? ""}
          </span>
          {conversation.kind === "group" && onlineCount > 0 && (
            <span className="shrink-0 text-xs text-green-600 dark:text-green-500">
              {onlineCount} {onlineLabel}
            </span>
          )}
        </div>
      </div>
    </button>
  )
}

function ConversationList({
  conversations,
  isLoading,
  currentUserId,
  isOnline,
  selectedConversationId,
  onSelect,
  onNewConversation,
  isReconnecting,
}: ConversationListProps) {
  const t = useTranslation()

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b p-3">
        <h1 className="text-lg font-semibold">{t.chat.title}</h1>
        <Button
          size="icon"
          variant="ghost"
          onClick={onNewConversation}
          aria-label={t.chat.new_conversation}
          title={t.chat.new_conversation}
        >
          <IconMessagePlus />
        </Button>
      </div>

      {isReconnecting && (
        <div className="border-b bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
          {t.chat.reconnecting}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-2">
        {isLoading ? (
          <div className="flex flex-col gap-2 p-1">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="flex items-center gap-3 px-2 py-1.5">
                <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : conversations && conversations.length > 0 ? (
          <div className="flex flex-col gap-0.5">
            {conversations.map((conversation) => (
              <ConversationRow
                key={conversation.id}
                conversation={conversation}
                currentUserId={currentUserId}
                isOnline={isOnline}
                selected={conversation.id === selectedConversationId}
                onSelect={onSelect}
                todayLabel={t.chat.today}
                onlineLabel={t.chat.online}
              />
            ))}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <IconMessageCircle2 className="h-10 w-10 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {t.chat.no_conversations}
            </p>
            <Button variant="outline" size="sm" onClick={onNewConversation}>
              {t.chat.new_conversation}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

export default ConversationList
