// EmailThreadSection.tsx — step 6.4 S14 (plan §7 row S14 "thread expand
// UI"): the reading pane's collapsible conversation section. Renders when
// the open message carries a threadKey AND the thread has more than one
// accessible member (`emailMessage.thread` — conversation order, the
// list-item shape, spanning folders). A sibling click hands the member's
// OWN id + mailbox to the page (./EmailClientPage's selectMessage) — the
// navigation crosses folders when the sibling lives elsewhere, and the
// Drafts branch (compose draft mode) stays the page's.
//
// Recorded decisions:
// - Default OPEN: the section exists to reveal the conversation; a
//   single-key toggle collapses it (aria-expanded, the disclosure
//   pattern).
// - The current member is highlighted (aria-current), never a link to
//   itself that would reload the same message.
// - NOT_FOUND (a foreign thread key) renders nothing — the section is an
//   enhancement over a message that already reads fine.
import { useState } from "react"
import { useTranslation } from "@bluevoid/i18n"
import { IconChevronDown, IconMessages } from "@tabler/icons-react"

import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

import { formatListDate, senderName } from "./emailDisplay"

interface EmailThreadSectionProps {
  threadKey: string
  currentMessageId: number
  /** Cross-folder sibling navigation (the page owns the Drafts branch). */
  onSelect: (id: number, mailbox: string | null) => void
}

function EmailThreadSection({
  threadKey,
  currentMessageId,
  onSelect,
}: EmailThreadSectionProps) {
  const t = useTranslation()
  const [open, setOpen] = useState(true)

  const { data: members } = trpc.emailMessage.thread.useQuery(
    { key: threadKey },
    {
      retry: false,
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    }
  )

  // Singletons and failed (foreign-key) fetches render nothing.
  if (members === undefined || members.length <= 1) return null

  return (
    <div className="border-b bg-muted/30">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm font-medium transition-colors hover:bg-accent/60"
      >
        <IconMessages className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span>{t.emailClient.thread.conversation}</span>
        <span
          className="rounded-full bg-muted px-1.5 py-0.5 text-xs leading-none font-semibold text-muted-foreground"
          aria-label={t.emailClient.thread.count}
        >
          {members.length}
        </span>
        <IconChevronDown
          className={cn(
            "ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform",
            !open && "-rotate-90"
          )}
        />
      </button>
      {open && (
        <ul className="pb-1.5" aria-label={t.emailClient.thread.conversation}>
          {members.map((member) => {
            const current = member.id === currentMessageId
            return (
              <li key={member.id}>
                <button
                  type="button"
                  aria-current={current ? "true" : undefined}
                  onClick={() => onSelect(member.id, member.mailbox)}
                  className={cn(
                    "flex w-full items-baseline gap-2 px-4 py-1.5 text-left transition-colors hover:bg-accent/60",
                    current && "bg-accent/80 hover:bg-accent/80"
                  )}
                >
                  <span
                    className={cn(
                      "w-36 shrink-0 truncate text-xs",
                      current
                        ? "font-semibold text-foreground"
                        : "text-muted-foreground"
                    )}
                  >
                    {senderName(member.from)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                    {member.snippet || member.subject}
                  </span>
                  <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground">
                    {formatListDate(member.date)}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export default EmailThreadSection
