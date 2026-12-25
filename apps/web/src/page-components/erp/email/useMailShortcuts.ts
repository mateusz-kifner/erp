// useMailShortcuts.ts — the React seam for ./mailShortcuts (step 6.4 S14):
// ONE document-level CAPTURE listener while the mail client page is mounted.
//
// CAPTURE is the composition point with the 6.9 app-wide layer: the
// provider's listener attaches in the BUBBLE phase on the same node, and
// capture listeners on one node ALWAYS fire before bubble ones regardless
// of registration order — so the mail page sees the key first (the
// provider's bubble listener would move to the END of the queue on every
// mail remount; capture keeps the order deterministic). When mail acts on
// a key it preventDefaults, and the app matcher's defaultPrevented rule
// stands it down — the designed first-consumer composition.
//
// Guards: the PURE matcher (./mailShortcuts) owns the typing guard, the
// modifier hygiene and defaultPrevented; this seam adds the OPEN-LAYER
// guard — while a Radix overlay owns the keyboard (dialog/sheet: the
// compose overlay, the cheat-sheet, attach-to-order; menu/listbox: the
// bulk bar's "Move to…" dropdown) EVERY mail binding stands down (the S13
// handoff: "global shortcuts must not fire while it is open"; plan §4.6:
// "ignored while … an open dialog has focus"). Radix renders its content
// with the role + data-state="open" — the selector is exact. The menu/
// listbox half is a DEV-RUN FINDING (S14): Radix closes an open dropdown
// on Escape, but the keydown still bubbles to this listener — without the
// guard the bulk bar's "Move to…" menu ate the very Escape that was
// supposed to only close it AND cleared the selection behind it (the bar
// unmounted mid-flow). Pinned by useMailShortcuts.test.tsx.
//
// Consume discipline (the provider's rule): preventDefault ONLY what is
// acted on — an id without a registered handler passes through untouched.
import { useEffect, useRef } from "react"

import { matchMailShortcut, type MailShortcutId } from "./mailShortcuts"

const OPEN_LAYER_SELECTOR =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]'

/** Handlers for the binding set — a missing entry means the key passes
 *  through unconsumed. Read through a ref: re-renders never re-attach. */
export type MailShortcutHandlers = Partial<Record<MailShortcutId, () => void>>

export function useMailShortcuts(handlers: MailShortcutHandlers): void {
  const handlersRef = useRef(handlers)
  useEffect(() => {
    handlersRef.current = handlers
  })

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      // Open-layer guard: an open overlay owns the keyboard (its focus trap
      // and its Escape are Radix's) — no mail binding fires behind it.
      if (document.querySelector(OPEN_LAYER_SELECTOR) !== null) return

      const id = matchMailShortcut(e)
      if (id === null) return

      const handler = handlersRef.current[id]
      if (handler === undefined) return
      e.preventDefault()
      handler()
    }
    // Capture phase — see the header (the 6.9 composition point).
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [])
}
