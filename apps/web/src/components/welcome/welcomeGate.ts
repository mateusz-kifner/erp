// welcomeGate.ts — the first-run gate for the 6.6 guided welcome: ONE
// localStorage key deciding whether the welcome auto-opens, plus the pure
// read/write the provider composes. The SVG editor's draft-persistence is
// the pattern source (recorded there): the PURE module never touches
// `window`/`localStorage` at import or call time — the caller passes the
// storage (or null), so SSR never reaches storage and a throwing storage
// (privacy mode) degrades instead of crashing.
//
// Recorded 6.6 judgments (operator asleep — best judgment, undoable):
//   - SEEN-ON-DISMISSAL: the flag is written when the guide CLOSES (any
//     path — X / Esc / Skip), not when it opens. A first-run visitor who
//     waves it away is "seen"; the manual entries (header button, settings)
//     keep working forever regardless.
//   - FAIL-OPEN-TO-SILENCE: when storage is unavailable or throws, the gate
//     reports SEEN (never auto-opens). The welcome must not become a
//     per-load nag in privacy mode; the manual entry points are unaffected
//     (they never read the gate).
//   - Key namespaced `bluevoid-*` like the locale cookie (the newest
//     convention in the app; the legacy-style bare keys — "flags",
//     "user-theme" — stay untouched).
export const WELCOME_SEEN_STORAGE_KEY = "bluevoid-welcome-seen"

/** The slice of `Storage` the gate uses — injectable, SSR-safe. */
export interface WelcomeStorage {
  getItem: (key: string) => string | null
  setItem: (key: string, value: string) => void
}

/**
 * The browser's localStorage as a `WelcomeStorage`, or null when storage is
 * unavailable (SSR, privacy mode). CALL THIS FROM AN EFFECT ONLY — the
 * property access itself can throw, and the server has no `localStorage`.
 */
export function browserWelcomeStorage(): WelcomeStorage | null {
  try {
    const storage = globalThis.localStorage
    return storage === undefined ? null : storage
  } catch {
    return null
  }
}

/**
 * True when the visitor has already seen (dismissed) the welcome — the
 * first-run trigger fires ONLY when this is false. null / throwing storage
 * reports SEEN (the fail-open-to-silence rule above).
 */
export function hasSeenWelcome(storage: WelcomeStorage | null): boolean {
  if (storage === null) return true
  try {
    return storage.getItem(WELCOME_SEEN_STORAGE_KEY) !== null
  } catch {
    return true
  }
}

/** Mark the welcome seen (idempotent; a throwing storage is swallowed). */
export function markWelcomeSeen(storage: WelcomeStorage | null): void {
  if (storage === null) return
  try {
    storage.setItem(WELCOME_SEEN_STORAGE_KEY, "1")
  } catch {
    // Storage disabled — the manual entries still work; nothing to do.
  }
}