// mailShortcuts.ts — the mail client's scoped keyboard bindings (step 6.4
// stage S14, plan §4.6), following the app-wide layer's pattern
// (lib/shortcuts/shortcuts.ts, TODO 6.9) and the SVG editor's precedent: a
// PURE matcher (structural event in, binding/null out), the §4.6 TYPING
// GUARD, modifier hygiene, and ONE binding table that drives both the
// matcher and the cheat-sheet section the page registers through
// useScopedShortcutSection (single source — the rows can never drift from
// the bindings, the NAVIGATION_TARGETS doctrine).
//
// COEXISTENCE with the 6.9 app-wide layer (Alt+1..0 navigation, Alt+N new,
// "/" global search, "?" cheat-sheet):
//   1. DISJOINT MODIFIERS — this matcher returns null for EVERY
//      ctrl/meta/alt combo: the app layer's navigation and Alt+N are
//      untouchable by construction (AltGr = Ctrl+Alt lands in the same
//      rule — Polish-layout "#" via AltGr never fires trash).
//   2. "/" — the app layer owns "/" as the global-search alias, and the
//      plan assigns "/" to focus the MAIL search (§4.6, the Gmail
//      convention). Composition rides the app layer's OWN first-consumer
//      rule (6.9 coexistence 1: "a page's own handler may [preventDefault].
//      The matcher stands down"): the mail listener attaches in the CAPTURE
//      phase (./useMailShortcuts) so it fires before the provider's BUBBLE
//      listener regardless of mount order, and consuming "/" makes the app
//      matcher stand down. Global search stays reachable on the mail page
//      through the untouched Ctrl+K.
//   3. "?" — NOT bound here: the app cheat-sheet opens on every page, and
//      this page's bindings surface INSIDE it as a registered section
//      (EMAIL_SHORTCUT_SECTION) rather than a second help dialog.
//   4. Enter/Esc/u/x/e/s/#/r/a/f/c/j/k — keys the app layer never binds;
//      the collision matrix in mailShortcuts.test.ts pins both directions.
//   5. defaultPrevented → stand down (the shared first-consumer rule).
import type { TranslationDictionary } from "@bluevoid/i18n"

import {
  isTypingTarget,
  type AppShortcutKeyEvent,
  type ScopedShortcutRow,
  type ScopedShortcutSection,
} from "@/lib/shortcuts/shortcuts"

/** What one keypress resolved to — `null` means "not mine" (pass through). */
export type MailShortcutId =
  | "down"
  | "up"
  | "open"
  | "back"
  | "toggleSelect"
  | "archive"
  | "star"
  | "trash"
  | "reply"
  | "replyAll"
  | "forward"
  | "compose"
  | "search"
  | "clear"

/** One table row: the binding id + its display keys + its label function. */
interface MailShortcutRow extends ScopedShortcutRow {
  readonly id: MailShortcutId
}

/**
 * THE binding table (plan §4.6's set). Display keys are what the cheat
 * sheet shows; the matcher maps the real `KeyboardEvent.key` values (see
 * KEY_TO_ID — "Esc" displays, "Escape" arrives).
 */
export const MAIL_SHORTCUT_ROWS: readonly MailShortcutRow[] = [
  { id: "down", keys: ["j"], label: (t) => t.emailClient.shortcuts.down },
  { id: "up", keys: ["k"], label: (t) => t.emailClient.shortcuts.up },
  { id: "open", keys: ["Enter"], label: (t) => t.emailClient.shortcuts.open },
  { id: "back", keys: ["u"], label: (t) => t.emailClient.shortcuts.back },
  {
    id: "toggleSelect",
    keys: ["x"],
    label: (t) => t.emailClient.shortcuts.toggle_select,
  },
  { id: "archive", keys: ["e"], label: (t) => t.emailClient.shortcuts.archive },
  { id: "star", keys: ["s"], label: (t) => t.emailClient.shortcuts.star },
  { id: "trash", keys: ["#"], label: (t) => t.emailClient.shortcuts.trash },
  { id: "reply", keys: ["r"], label: (t) => t.emailClient.shortcuts.reply },
  {
    id: "replyAll",
    keys: ["a"],
    label: (t) => t.emailClient.shortcuts.reply_all,
  },
  { id: "forward", keys: ["f"], label: (t) => t.emailClient.shortcuts.forward },
  { id: "compose", keys: ["c"], label: (t) => t.emailClient.shortcuts.compose },
  { id: "search", keys: ["/"], label: (t) => t.emailClient.shortcuts.search },
  { id: "clear", keys: ["Esc"], label: (t) => t.emailClient.shortcuts.clear },
]

/**
 * The cheat-sheet SECTION the mail page registers while mounted (the
 * provider's scoped-section registry, TODO 6.9's extension). Module
 * constant — the registration effect keys on object identity.
 */
export const EMAIL_SHORTCUT_SECTION: ScopedShortcutSection = {
  label: (t: TranslationDictionary) => t.emailClient.shortcuts.section,
  rows: MAIL_SHORTCUT_ROWS,
}

/**
 * display key -> binding id, built once from the table (single source).
 * Single-character keys get a lowercase alias (the matcher case-folds);
 * "Esc" additionally maps the real key value "Escape".
 */
const KEY_TO_ID: ReadonlyMap<string, MailShortcutId> = (() => {
  const map = new Map<string, MailShortcutId>()
  for (const row of MAIL_SHORTCUT_ROWS) {
    for (const key of row.keys) {
      map.set(key, row.id)
      if (key.length === 1) map.set(key.toLowerCase(), row.id)
      if (key === "Esc") map.set("Escape", row.id)
    }
  }
  return map
})()

/**
 * True when the event target is (inside) a natively activatable element —
 * the Enter guard: a focused row button already opens on the native Enter
 * activation, so the binding must not fire a SECOND open on top of it.
 * (The typing guard covers input/textarea/select/contenteditable; this
 * covers the activatable rest.)
 */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (el === null || typeof el.closest !== "function") return false
  return (
    el.closest("button, a, summary, [role='button'], [role='link']") !== null
  )
}

/**
 * Match one keypress against the mail binding set. Returns the resolved
 * id, or NULL ("not mine" — pass through untouched). Order of checks =
 * the recorded coexistence rules above.
 */
export function matchMailShortcut(
  e: AppShortcutKeyEvent
): MailShortcutId | null {
  // 4. First-consumer rule (shared with the app layer).
  if (e.defaultPrevented) return null
  // §4.6: never fire from a text-entry surface (the 6.9 guard, imported —
  // page-components → lib is the legal direction).
  if (isTypingTarget(e.target)) return null
  // 1. Modifier hygiene: Alt/Ctrl/Cmd combos are never the mail layer's.
  if (e.ctrlKey || e.metaKey || e.altKey) return null
  // Shift+letter never matches; "#" is the one Shift key (US Shift+3).
  if (e.shiftKey && e.key !== "#") return null

  const id =
    KEY_TO_ID.get(e.key) ??
    (e.key.length === 1 ? KEY_TO_ID.get(e.key.toLowerCase()) : undefined)
  if (id === undefined) return null

  // Enter only when focus is NOT on a natively activatable element (the
  // native click already opens the focused row — no double navigation).
  if (id === "open" && isInteractiveTarget(e.target)) return null
  return id
}
