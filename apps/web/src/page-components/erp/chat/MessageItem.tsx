// One thread message row (step 4 stage C) — design §7.2 "Thread pane":
// sender name + time + body (plain text, escaped by React — no markdown
// in v1), own messages right-aligned.
//
// 6.5 B2 (plan C2/A2): the hand-rolled bubble divs become the app-local
// `Bubble` primitive (registry radix-vega — landed in B1): own =
// `variant="default" align="end"`, other = `variant="muted" align="start"`.
// The sender-name + timestamp rows stay inside `BubbleContent`; the
// pending opacity stays (on the Bubble root). Recorded visual deltas
// (plan §8 risk 2 — "near-exact parity"): `rounded-2xl` → `rounded-xl`
// (BubbleContent), the `rounded-br-sm`/`rounded-bl-sm` tail corners drop,
// `leading-relaxed` arrives; tokens identical (primary/muted). The old
// per-row flex alignment wrapper is gone — Bubble's `data-align`
// self-end/self-start does the alignment inside the thread's flex-col
// container (ConversationThread unchanged, plan §7.2).
//
// Optimistic pending sends render at reduced opacity with a clock hint
// until the server echo replaces them (design §7.2 / stage-B notes:
// delivery is at-least-once, dedupe by id).
import { useTranslation } from "@bluevoid/i18n"
import { IconClock } from "@tabler/icons-react"
import { cn } from "@/utils/cn"

import { Bubble, BubbleContent } from "@/components/ui/Bubble"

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
    <Bubble
      data-message-key={item.key}
      variant={isOwn ? "default" : "muted"}
      align={isOwn ? "end" : "start"}
      className={cn("md:max-w-[70%]", item.pending && "opacity-60")}
    >
      <BubbleContent>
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
      </BubbleContent>
    </Bubble>
  )
}

export default MessageItem