// One thread message row (step 4 stage C) — design §7.2 "Thread pane":
// sender name + time + body (plain text, escaped by React — no markdown
// in v1), own messages right-aligned.
//
// Optimistic pending sends render at reduced opacity with a clock hint
// until the server echo replaces them (design §7.2 / stage-B notes:
// delivery is at-least-once, dedupe by id).
import { useTranslation } from "@bluevoid/i18n"
import { IconClock } from "@tabler/icons-react"
import { cn } from "@/utils/cn"

import type { ChatThreadItem } from "./chatTypes"
import { formatChatTime } from "./chatTime"

interface MessageItemProps {
  item: ChatThreadItem
  isOwn: boolean
  /** Group threads show the sender name on others' messages (design §7.2). */
  showSenderName: boolean
  senderName: string
}

function MessageItem({
  item,
  isOwn,
  showSenderName,
  senderName,
}: MessageItemProps) {
  const t = useTranslation()

  return (
    <div
      className={cn("flex", isOwn ? "justify-end" : "justify-start")}
      data-message-key={item.key}
    >
      <div
        className={cn(
          "max-w-[80%] rounded-2xl px-3 py-2 text-sm md:max-w-[70%]",
          isOwn
            ? "rounded-br-sm bg-primary text-primary-foreground"
            : "rounded-bl-sm bg-muted",
          item.pending && "opacity-60"
        )}
      >
        {showSenderName && !isOwn && (
          <div className="mb-0.5 text-xs font-semibold text-foreground/80">
            {senderName}
          </div>
        )}
        <div className="break-words whitespace-pre-wrap">{item.body}</div>
        <div
          className={cn(
            "mt-1 flex items-center justify-end gap-1 text-[10px]",
            isOwn ? "text-primary-foreground/70" : "text-muted-foreground"
          )}
        >
          {item.pending && <IconClock className="h-3 w-3" aria-hidden />}
          {formatChatTime(item.createdAt, t.chat.today)}
        </div>
      </div>
    </div>
  )
}

export default MessageItem
