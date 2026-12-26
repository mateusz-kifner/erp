// shortcuts.ts — the APP-WIDE keyboard bindings (TODO 6.9, operator-requested
// 2026-12-25): the most obvious actions in the whole application, in ONE
// pure matcher the shared provider composes into. The SVG editor's
// shortcuts.ts (packages/svg-editor/src/ui, stage S11) is the freshest
// precedent and the pattern source: PURE handler (structural event in,
// binding/null out), the §4.6 TYPING GUARD inside the pure module, modifier
// hygiene, and a collision matrix against the editor's scoped set (pinned in
// shortcuts.test.ts).
//
// THE SCHEME (recorded 6.9 adjudication — one scheme, minimal set):
//   - NAVIGATION: Alt+1 … Alt+0 — the ten sections of the operator's list,
//     in the order the operator listed them (tasks, customers, orders,
//     products, expenses, calendar, chat, email, settings, SVG editor).
//     Alt+digits are unbound in Chrome/Firefox on Windows/macOS/Linux and
//     in devtools; the editor handler passes EVERY Alt combo through
//     unconsumed (its recorded "Alt is never consumed" rule), so the two
//     layers cannot collide by construction. AltGr (Ctrl+Alt) lands in the
//     ctrl/meta rule below — Polish-layout AltGr letters never navigate.
//   - ACTIONS: Alt+N (new entity — pages register the command; unregistered
//     pages pass the key through), plus the TWO established bare-key
//     conventions: "/" (search — GitHub/Gmail) and "?" (this cheat-sheet —
//     GitHub/Gmail). Neither key is owned by the editor, the browser, or
//     any existing app handler (the Header search's pre-existing Ctrl+K is
//     mantine useHotkeys — a different layer, untouched, listed in the
//     dialog as-is).
//   - NO Ctrl/Cmd bindings, ever: Ctrl is browser/devtools-saturated
//     (reload, new tab, find, devtools) and the editor owns Ctrl+Z/Y on its
//     canvas; the matcher returns null for every ctrl/meta combo.
//
// COEXISTENCE RULES with the editor's scoped set (all three pinned):
//   1. defaultPrevented — another layer already consumed the key (the
//      editor's canvas chain preventDefaults what it handles; a page's own
//      handler may too). The matcher stands down: first-consumer wins.
//   2. TYPING GUARD — input/textarea/select/contenteditable stand down from
//      EVERY binding (the §4.6 pattern, duplicated here on purpose: the
//      editor's copy lives in the svg-editor package (PC33), and lib →
//      @bluevoid/svg-editor would be a layering violation that drags the
//      editor package into the app-wide chunk. Two small, stable copies;
//      the collision matrix pins the semantics).
//   3. DISJOINT KEY SETS — the editor owns bare V/R/C/L, arrows, Delete/
//      Backspace, Escape, +/=/- /0 and Ctrl/Cmd+Z/Y; this layer owns ONLY
//      Alt-combos, "/" and "?". The intersection is empty (matrix test).
import type { TranslationDictionary } from "@bluevoid/i18n"

// ---------------------------------------------------------------------------
// Typing-context guard (§4.6 pattern — the editor's shortcuts.ts twin)
// ---------------------------------------------------------------------------

/**
 * True when the event target is a text-entry surface where every binding
 * must stand down: input/textarea/select + contenteditable. Semantics mirror
 * the SVG editor's `isTypingTarget` (the duplication rationale is in the
 * file header): contenteditable is checked TWO ways — the browser's
 * `isContentEditable` ground truth AND the attribute ("true"/""/plaintext-
 * only"; only "false" opts out) — because jsdom implements neither the
 * property nor the getter, and the attribute path is exact in real browsers.
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (el === null || typeof el.tagName !== "string") return false
  if (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT"
  ) {
    return true
  }
  const contentEditable = el.getAttribute("contenteditable")
  return (
    el.isContentEditable === true ||
    (contentEditable !== null && contentEditable !== "false")
  )
}

// ---------------------------------------------------------------------------
// The structural event + the binding types
// ---------------------------------------------------------------------------

/**
 * The event fields the matcher reads — STRUCTURAL so the pure module stays
 * testable without a React (or even DOM-event) instance. The native
 * KeyboardEvent the provider's document listener receives is assignable to
 * this; `defaultPrevented` rides along (coexistence rule 1).
 */
export interface AppShortcutKeyEvent {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  readonly target: EventTarget | null
  readonly defaultPrevented: boolean
}

/** Page-composed commands — registered per mounted page via useAppShortcut. */
export type AppCommandId =
  /** The page's create action (list pages: the Add modal; chat: new conversation). */
  | "new"
  /** Open/toggle the Header's global search (the "/" half of Ctrl+K). */
  | "search"
  /** Toggle the cheat-sheet dialog (provider-built-in, never unregistered). */
  | "help"

/** One navigation target: the Alt+<digit> destination + its cheat-sheet label. */
export interface NavigationTarget {
  readonly digit: string
  readonly href: string
  /** The cheat-sheet row label — the i18n dictionary, typed at compile time. */
  readonly label: (t: TranslationDictionary) => string
}

// ---------------------------------------------------------------------------
// Page-scoped cheat-sheet sections (step 6.4 S14)
// ---------------------------------------------------------------------------

/**
 * One cheat-sheet row a PAGE contributes while it is mounted: the key
 * cluster as displayed (`["j"]`, `["Enter"]`, …) + its label function
 * (the NAVIGATION_TARGETS pattern — the i18n dictionary, typed at compile
 * time). The rows are DISPLAY data only: the page's own matcher owns the
 * bindings; a section can never add or steal a key from the app layer.
 */
export interface ScopedShortcutRow {
  readonly keys: readonly string[]
  readonly label: (t: TranslationDictionary) => string
}

/**
 * A page-scoped section of the "?" cheat-sheet (step 6.4 S14's composition
 * with 6.9): pages REGISTER a section while mounted (the provider's command
 * registry pattern — last registration wins for a duplicate id, unmount
 * removes only the caller's own); the app-wide dialog renders the registered
 * sections below its own two columns. The app layer keeps owning EVERY key
 * (Alt-combos, "/", "?") — mail-style pages contribute discoverability, not
 * bindings; their scoped matcher consumes keys before this layer sees them
 * (the defaultPrevented first-consumer rule, pinned in the collision matrix).
 */
export interface ScopedShortcutSection {
  readonly label: (t: TranslationDictionary) => string
  readonly rows: readonly ScopedShortcutRow[]
}

/**
 * The ten sections, in the operator's 6.9 list order (recorded: the operator
 * listed them tasks-first; the nav rail's visual order differs and carries
 * debug-only entries, so the digits follow the operator's list and the
 * cheat-sheet names each row — learnability lives in the dialog, not the
 * digit order). Labels reuse the existing dictionary (single source); only
 * `svg_editor` is a new key (the nav rail hard-codes the Polish label).
 */
export const NAVIGATION_TARGETS: readonly NavigationTarget[] = [
  { digit: "1", href: "/erp/task", label: (t) => t.task.plural },
  { digit: "2", href: "/erp/customer", label: (t) => t.customer.plural },
  { digit: "3", href: "/erp/order", label: (t) => t.order.plural },
  { digit: "4", href: "/erp/product", label: (t) => t.product.plural },
  { digit: "5", href: "/erp/expense", label: (t) => t.expense.plural },
  { digit: "6", href: "/erp/calendar", label: (t) => t.calendar },
  { digit: "7", href: "/erp/chat", label: (t) => t.chat.title },
  { digit: "8", href: "/erp/email", label: (t) => t.emailMessage.plural },
  { digit: "9", href: "/erp/settings", label: (t) => t.settings.plural },
  { digit: "0", href: "/erp/svg-editor", label: (t) => t.svg_editor },
]

/** digit → target, built once from the table above (single source). */
const DIGIT_TO_TARGET: Readonly<Record<string, NavigationTarget>> =
  Object.fromEntries(NAVIGATION_TARGETS.map((target) => [target.digit, target]))

/** What one keypress resolved to — `null` means "not mine" (pass through). */
export type AppShortcutBinding =
  | { readonly kind: "goto"; readonly target: NavigationTarget }
  | { readonly kind: "command"; readonly id: AppCommandId }

// ---------------------------------------------------------------------------
// The matcher
// ---------------------------------------------------------------------------

/**
 * Match one keypress against the app-wide binding set. Returns the resolved
 * binding, or NULL ("not mine" — the provider lets the event pass through
 * untouched, no preventDefault).
 *
 * Order of checks (each one a recorded coexistence rule):
 *   1. defaultPrevented → null (another layer consumed the key first).
 *   2. typing guard → null (never fire from a text-entry surface).
 *   3. ctrl/meta → null (Ctrl is browser/devtools/editor territory — the
 *      app layer binds NO Ctrl/Cmd chord, ever).
 *   4. Alt combos: digits navigate; Alt+N is the only Alt letter (the "new
 *      entity" command). Everything else Alt — arrows (browser history),
 *      Space, F-keys, other letters — passes through.
 *   5. Bare "/" (search) and "?" (cheat-sheet) — the two established
 *      conventions; Shift is allowed on "?" (that IS how it is typed).
 */
export function matchAppShortcut(
  e: AppShortcutKeyEvent
): AppShortcutBinding | null {
  // 1. Coexistence: first consumer wins (the editor canvas chain and any
  //    page handler that consumed the key already said no to this layer).
  if (e.defaultPrevented) return null
  // 2. §4.6: never fire a binding from a text-entry surface.
  if (isTypingTarget(e.target)) return null
  // 3. Ctrl/Cmd are never the app layer's (AltGr = Ctrl+Alt lands here too).
  if (e.ctrlKey || e.metaKey) return null

  if (e.altKey) {
    // 4a. Alt+digit → section navigation (case: digits are layout-stable).
    const target = DIGIT_TO_TARGET[e.key]
    if (target !== undefined) return { kind: "goto", target }
    // 4b. Alt+N → the page's create command (case-insensitive, the editor's
    //     tool-key convention; an accented AltGr-letter like "ń" never
    //     matches "n" after toLowerCase — Polish-layout safe).
    if (e.key.toLowerCase() === "n") return { kind: "command", id: "new" }
    return null
  }

  // 5. The two bare conventions.
  if (e.key === "/") return { kind: "command", id: "search" }
  if (e.key === "?") return { kind: "command", id: "help" }
  return null
}
