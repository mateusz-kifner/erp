// S12 (step 6.4, plan §4) — the three-pane email client shell: sidebar
// (./EmailSidebar) + list (./EmailListPane) + reading (./EmailReadingPane).
// Height is `100dvh - 3.5rem` because LayoutERP's main is `pt-14` (the
// chat page's precedent — the page fills the remaining viewport without
// scrolling the document).
//
// Mobile (the chat swap pattern): the sidebar becomes a left Sheet
// (triggered from the list toolbar's folder button); list and reading
// swap — with a selection the reading pane takes the full width (back
// button in its header), without one only the list shows.
//
// Each pane sits in its own ErrorBoundary: one pane failing (e.g. a
// broken message body) must not take the whole client down. The
// fallbacks stay in English deliberately — a boundary that fires while
// the dictionary itself is failing still renders.
//
// Recorded decisions:
// - The route's `$uid` segment is the DB message id here (the legacy
//   IMAP-uid deep links are superseded — see ./EmailReadingPane).
// - The `/` -> `-` mailbox encoding is the legacy route convention kept
//   as-is (nested "Archive/Sub" folders break single-segment routes in
//   legacy exactly the same way; recorded in EmailViewApi's port notes).
// - `useEmailEvents` is NOT mounted here: §7's dependency column gives
//   S12 only S2/S3/S5 — the new-mail pill + cache invalidations are
//   S14's (S14 depends on S10+S12 and owns the hook).
import { useTranslation } from "@bluevoid/i18n"
import type { PublicEmailCredential } from "@bluevoid/email"
import { IconMail } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { ErrorBoundary } from "react-error-boundary"

import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui/Sheet"
import { useIsMobile } from "@/hooks/useIsMobile"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

import EmailCompose, { type ComposeIntent } from "./EmailCompose"
import EmailListPane from "./EmailListPane"
import EmailReadingPane from "./EmailReadingPane"
import EmailSidebar from "./EmailSidebar"

interface EmailClientPageProps {
  emailConfig: PublicEmailCredential
  mailbox: string
  /** The selected message's DB id (route param), or null. */
  selectedMessageId: number | null
}

function paneFallback() {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <p className="text-sm text-muted-foreground">
        This pane failed to load.
      </p>
    </div>
  )
}

function EmailClientPage({
  emailConfig,
  mailbox,
  selectedMessageId,
}: EmailClientPageProps) {
  const t = useTranslation()
  const navigate = useNavigate()
  const utils = trpc.useUtils()
  const isMobile = useIsMobile()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  // S13: the compose overlay's intent (null = closed). The overlay is
  // conditionally mounted, so every open is a fresh component (fresh
  // prefill/autosave state) and there is no SSR surface for it.
  const [composeIntent, setComposeIntent] = useState<ComposeIntent | null>(null)

  const user = String(emailConfig.user)
  const encodedMailbox = mailbox.replace("/", "-")

  const navigateToFolder = (nextMailbox: string) => {
    void navigate({
      to: "/erp/email/$user/$mailbox",
      params: { user, mailbox: nextMailbox.replace("/", "-") },
    })
  }

  const selectMessage = (id: number) => {
    // S13 (§4.4): a Drafts row opens the compose overlay in draft mode
    // (restoring the fields) instead of navigating to the reading pane —
    // drafts are compose state, not reading material.
    if (mailbox === "Drafts") {
      setComposeIntent({ mode: "draft", messageId: id })
      return
    }
    void navigate({
      to: "/erp/email/$user/$mailbox/$uid",
      params: { user, mailbox: encodedMailbox, uid: String(id) },
    })
  }

  const openReply = (mode: "reply" | "replyAll" | "forward") => {
    if (selectedMessageId === null) return
    setComposeIntent({ mode, messageId: selectedMessageId })
  }

  const closeCompose = () => {
    setComposeIntent(null)
    // The overlay may have created/updated draft rows (autosave,
    // close-flush, send-consumption) — refresh every emailMessage-keyed
    // query (prefix match, incl. the Starred fan-out's custom key).
    void utils.emailMessage.invalidate()
  }

  const showReading = selectedMessageId !== null
  const listVisible = !showReading || !isMobile
  const readingVisible = showReading

  return (
    <div className="flex h-[calc(100dvh-3.5rem)]">
      {/* Desktop sidebar (mobile gets the Sheet below). */}
      <div className="hidden h-full shrink-0 md:block">
        <ErrorBoundary fallback={paneFallback()}>
          <EmailSidebar mailbox={mailbox} onNavigate={navigateToFolder} />
        </ErrorBoundary>
      </div>

      {/* Mobile sidebar sheet. */}
      <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <SheetContent side="left" className="w-72 max-w-[85vw] p-0 sm:max-w-xs">
          {/* Radix's DialogContent (which Sheet wraps) requires a title
              for screen readers — visually hidden, the folder nav below
              labels itself. */}
          <SheetTitle className="sr-only">
            {t.emailClient.folders.title}
          </SheetTitle>
          <ErrorBoundary fallback={paneFallback()}>
            <EmailSidebar
              mailbox={mailbox}
              className="w-full"
              onNavigate={(nextMailbox) => {
                setSidebarOpen(false)
                navigateToFolder(nextMailbox)
              }}
            />
          </ErrorBoundary>
        </SheetContent>
      </Sheet>

      {/* List pane. */}
      <aside
        className={cn(
          "h-full w-full shrink-0 md:w-96",
          !listVisible && "hidden md:block",
        )}
      >
        <ErrorBoundary fallback={paneFallback()}>
          <EmailListPane
            mailbox={mailbox}
            selectedMessageId={selectedMessageId}
            onSelect={selectMessage}
            onOpenSidebar={() => setSidebarOpen(true)}
            onCompose={() => setComposeIntent({ mode: "new" })}
          />
        </ErrorBoundary>
      </aside>

      {/* Reading pane (desktop placeholder when nothing is selected). */}
      <main
        className={cn(
          "h-full min-w-0 flex-1",
          !readingVisible && "hidden md:block",
        )}
      >
        {readingVisible ? (
          <ErrorBoundary fallback={paneFallback()}>
            <EmailReadingPane
              key={selectedMessageId}
              messageId={selectedMessageId}
              emailConfig={emailConfig}
              mailbox={mailbox}
              onBack={() => navigateToFolder(mailbox)}
              onReply={openReply}
            />
          </ErrorBoundary>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <IconMail className="h-12 w-12 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {t.emailClient.reading.select_prompt}
            </p>
          </div>
        )}
      </main>

      {/* S13: the compose overlay (§4.4) — conditionally mounted. */}
      {composeIntent && (
        <EmailCompose
          intent={composeIntent}
          emailConfig={emailConfig}
          onClose={closeCompose}
        />
      )}
    </div>
  )
}

export default EmailClientPage