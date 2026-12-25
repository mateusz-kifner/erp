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
// S14 (step 6.4, plan §7 row S14) turns the shell INTO the client's
// interaction owner:
// - `useEmailEvents(emailConfig.id)` MOUNTS here (S10's handoff: S14 owns
//   the mount) — cache invalidations, the sync panel's progress and the
//   new-mail pill all flow from it.
// - Selection state ({ids} + the shift-range anchor ref), the j/k cursor,
//   and the bulk runner (./useEmailActions) live here; the list pane and
//   the bulk bar are stateless views over them.
// - The keyboard layer: ./useMailShortcuts (document capture phase) +
//   the scoped cheat-sheet section registered through the 6.9 provider.
//   Composition with the app-wide layer is recorded in ./mailShortcuts.
// - Recorded decisions: no auto-mark-read on open (explicit toggles
//   only); reconciliation = invalidation (no optimistic cache surgery);
//   selection clears after bulk actions, on folder change and on Esc;
//   no undo-trash toast (S4's `restore` exists for a future stage).
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "@bluevoid/i18n"
import type { PublicEmailCredential } from "@bluevoid/email"
import type { BulkActionOp } from "@bluevoid/email-message"
import { IconMail } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { ErrorBoundary } from "react-error-boundary"

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/Sheet"
import { useIsMobile } from "@/hooks/useIsMobile"
import { useScopedShortcutSection } from "@/lib/shortcuts/ShortcutsProvider"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

import EmailBulkBar from "./EmailBulkBar"
import EmailCompose, { type ComposeIntent } from "./EmailCompose"
import EmailListPane, { type VisibleItem } from "./EmailListPane"
import EmailReadingPane from "./EmailReadingPane"
import EmailSidebar from "./EmailSidebar"
import { EMAIL_SHORTCUT_SECTION } from "./mailShortcuts"
import { useEmailBulkAction } from "./useEmailActions"
import { useEmailEvents } from "./useEmailEvents"
import { useMailShortcuts } from "./useMailShortcuts"

interface EmailClientPageProps {
  emailConfig: PublicEmailCredential
  mailbox: string
  /** The selected message's DB id (route param), or null. */
  selectedMessageId: number | null
}

function paneFallback() {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <p className="text-sm text-muted-foreground">This pane failed to load.</p>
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

  // S14: the live events (the S10 handoff — mounted here, scoped to the
  // selected account's credential).
  const events = useEmailEvents(emailConfig.id)

  // S14: the checkbox selection + the shift-range anchor (the anchor is
  // NOT state — it never renders; the ref keeps range logic out of the
  // render cycle).
  const [selection, setSelection] = useState<number[]>([])
  const anchorRef = useRef<number | null>(null)

  // S14: the keyboard cursor (roving tabindex in the list pane).
  const [cursorId, setCursorId] = useState<number | null>(null)

  // The pane's ordered visible rows (id + starred) — the j/k, x and s
  // handlers read this ref (the pane reports through a stable callback).
  const visibleItemsRef = useRef<readonly VisibleItem[]>([])
  const handleVisibleItemsChange = useCallback(
    (items: readonly VisibleItem[]) => {
      visibleItemsRef.current = items
    },
    []
  )

  const searchInputRef = useRef<HTMLInputElement>(null)

  const bulk = useEmailBulkAction()

  const user = String(emailConfig.user)

  const navigateToFolder = (nextMailbox: string) => {
    void navigate({
      to: "/erp/email/$user/$mailbox",
      params: { user, mailbox: nextMailbox.replace("/", "-") },
    })
  }

  // S14: selection lifecycle — cleared on folder change (the ids belong
  // to the old folder's rows), after bulk actions and on Esc.
  const clearSelection = useCallback(() => {
    setSelection([])
    anchorRef.current = null
  }, [])
  useEffect(() => {
    clearSelection()
    setCursorId(null)
  }, [mailbox, clearSelection])

  const toggleSelect = useCallback((id: number, shiftKey: boolean) => {
    const anchor = anchorRef.current
    if (shiftKey && anchor !== null) {
      // Range from the anchor over the ORDERED visible ids.
      const ids = visibleItemsRef.current.map((item) => item.id)
      const from = ids.indexOf(anchor)
      const to = ids.indexOf(id)
      if (from !== -1 && to !== -1) {
        const [lo, hi] = from <= to ? [from, to] : [to, from]
        const range = ids.slice(lo, hi + 1)
        setSelection((prev) => {
          const merged = new Set(prev)
          for (const rangeId of range) merged.add(rangeId)
          return [...merged]
        })
        return
      }
    }
    setSelection((prev) =>
      prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id]
    )
    anchorRef.current = id
  }, [])

  /** The ids a keyboard bulk action targets: the selection when there
   *  is one, else the cursor row. */
  const idsForAction = useCallback((): number[] => {
    if (selection.length > 0) return selection
    return cursorId !== null ? [cursorId] : []
  }, [selection, cursorId])

  const runBulk = useCallback(
    (op: BulkActionOp, mailboxArg?: string) => {
      const ids = idsForAction()
      if (ids.length === 0) return
      bulk.run(op, ids, mailboxArg)
      // Recorded: the selection clears after a bulk action.
      clearSelection()
    },
    [idsForAction, bulk, clearSelection]
  )

  const moveCursor = useCallback((delta: 1 | -1) => {
    const ids = visibleItemsRef.current.map((item) => item.id)
    if (ids.length === 0) return
    setCursorId((prev) => {
      const idx = prev === null ? -1 : ids.indexOf(prev)
      const nextIdx =
        idx === -1
          ? delta === 1
            ? 0
            : ids.length - 1
          : Math.min(ids.length - 1, Math.max(0, idx + delta))
      return ids[nextIdx] ?? null
    })
  }, [])

  const selectMessage = useCallback(
    (id: number, targetMailbox?: string | null) => {
      // S14: the cursor follows an explicit open (the row focus effect
      // in the list pane rides it).
      setCursorId(id)
      // S13 (§4.4): a Drafts row opens the compose overlay in draft mode
      // (restoring the fields) instead of navigating to the reading pane
      // — drafts are compose state, not reading material. The thread
      // section may target another folder (cross-folder siblings), so
      // the Drafts branch reads the TARGET mailbox, not the current one.
      const target = targetMailbox ?? mailbox
      if (target === "Drafts") {
        setComposeIntent({ mode: "draft", messageId: id })
        return
      }
      void navigate({
        to: "/erp/email/$user/$mailbox/$uid",
        params: {
          user,
          mailbox: target.replace("/", "-"),
          uid: String(id),
        },
      })
    },
    [mailbox, navigate, user]
  )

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

  // S14: the scoped binding table (one source: ./mailShortcuts) feeds
  // BOTH the matcher (./useMailShortcuts, capture phase) and the app
  // cheat-sheet's registered section.
  useScopedShortcutSection("email", EMAIL_SHORTCUT_SECTION)
  useMailShortcuts({
    down: () => moveCursor(1),
    up: () => moveCursor(-1),
    open: () => {
      if (cursorId !== null) selectMessage(cursorId)
    },
    back: () => {
      if (selectedMessageId !== null) navigateToFolder(mailbox)
      else clearSelection()
    },
    toggleSelect: () => {
      if (cursorId !== null) toggleSelect(cursorId, false)
    },
    archive: () => runBulk("move", "Archive"),
    star: () => {
      const ids = idsForAction()
      if (ids.length === 0) return
      // Toggle semantics: unstar only when EVERY target is starred.
      const starredById = new Map(
        visibleItemsRef.current.map((item) => [item.id, item.starred])
      )
      const allStarred = ids.every((id) => starredById.get(id) === true)
      runBulk(allStarred ? "unstar" : "star")
    },
    trash: () => runBulk("trash"),
    reply: () => openReply("reply"),
    replyAll: () => openReply("replyAll"),
    forward: () => openReply("forward"),
    compose: () => setComposeIntent({ mode: "new" }),
    search: () => {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    },
    clear: () => {
      if (selection.length > 0) clearSelection()
      else setCursorId(null)
    },
  })

  const showReading = selectedMessageId !== null
  const listVisible = !showReading || !isMobile
  const readingVisible = showReading

  return (
    <div className="flex h-[calc(100dvh-3.5rem)]">
      {/* Desktop sidebar (mobile gets the Sheet below). */}
      <div className="hidden h-full shrink-0 md:block">
        <ErrorBoundary fallback={paneFallback()}>
          <EmailSidebar
            mailbox={mailbox}
            onNavigate={navigateToFolder}
            credentialId={emailConfig.id}
            isReconnecting={events.isReconnecting}
            progress={events.progress}
          />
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
              credentialId={emailConfig.id}
              isReconnecting={events.isReconnecting}
              progress={events.progress}
              onNavigate={(nextMailbox) => {
                setSidebarOpen(false)
                navigateToFolder(nextMailbox)
              }}
            />
          </ErrorBoundary>
        </SheetContent>
      </Sheet>

      {/* List pane (+ the S14 bulk bar floating over it). */}
      <aside
        className={cn(
          "relative h-full w-full shrink-0 md:w-96",
          !listVisible && "hidden md:block"
        )}
      >
        <ErrorBoundary fallback={paneFallback()}>
          <EmailListPane
            mailbox={mailbox}
            selectedMessageId={selectedMessageId}
            onSelect={selectMessage}
            onOpenSidebar={() => setSidebarOpen(true)}
            onCompose={() => setComposeIntent({ mode: "new" })}
            searchInputRef={searchInputRef}
            onVisibleItemsChange={handleVisibleItemsChange}
            cursorId={cursorId}
            selectedIds={selection}
            onToggleSelect={toggleSelect}
            onRowAction={(op, id, rowMailbox) => bulk.run(op, [id], rowMailbox)}
            newMailCount={events.newMailCount}
            onNewMailConsumed={events.clearNewMailCount}
          />
        </ErrorBoundary>
        {selection.length > 0 && (
          <EmailBulkBar
            selectedCount={selection.length}
            currentMailbox={mailbox}
            onAction={(op, targetMailbox) => {
              bulk.run(op, selection, targetMailbox)
              clearSelection()
            }}
            onClear={clearSelection}
          />
        )}
      </aside>

      {/* Reading pane (desktop placeholder when nothing is selected).
          S15 a11y pass: a <section>, NOT a nested <main> — LayoutERP's
          shell already owns the page's single main landmark (S14's
          recorded follow-up: two main landmarks trip strict-mode
          locators). */}
      <section
        className={cn(
          "h-full min-w-0 flex-1",
          !readingVisible && "hidden md:block"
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
              onSelectMessage={selectMessage}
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
      </section>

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
