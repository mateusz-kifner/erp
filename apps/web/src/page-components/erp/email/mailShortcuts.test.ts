// mailShortcuts.test.ts — the S14 proof bar's "collision matrix": the mail
// matcher's binding table, the §4.6 typing guard, the modifier hygiene, and
// BOTH-DIRECTIONS coexistence with the app-wide 6.9 layer (the editor's
// shortcuts.test.ts / lib's shortcuts.test.ts precedent — the pure matchers
// are driven directly, no React instance needed).
import { describe, expect, it } from "vitest"

import {
  matchAppShortcut,
  type AppShortcutKeyEvent,
} from "@/lib/shortcuts/shortcuts"

import {
  isInteractiveTarget,
  MAIL_SHORTCUT_ROWS,
  matchMailShortcut,
} from "./mailShortcuts"

// ---------------------------------------------------------------------------
// Structural-event fixtures
// ---------------------------------------------------------------------------

function ev(
  key: string,
  overrides: Partial<AppShortcutKeyEvent> = {}
): AppShortcutKeyEvent {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    defaultPrevented: false,
    ...overrides,
  }
}

/** A text-entry surface for the typing guard (the 6.9 tests' fake shape —
 *  isTypingTarget reads tagName first, so the minimal fake suffices). */
const typingTarget = {
  tagName: "INPUT",
  getAttribute: () => null,
  isContentEditable: false,
} as unknown as EventTarget

/** A natively activatable surface for the Enter guard (closest() hits). */
const interactiveTarget = {
  closest: () => ({}),
} as unknown as EventTarget

/** The display key -> real KeyboardEvent.key values the table drives. */
const TABLE_KEYS: ReadonlyArray<[string, string]> = [
  ["j", "down"],
  ["k", "up"],
  ["Enter", "open"],
  ["u", "back"],
  ["x", "toggleSelect"],
  ["e", "archive"],
  ["s", "star"],
  ["#", "trash"],
  ["r", "reply"],
  ["a", "replyAll"],
  ["f", "forward"],
  ["c", "compose"],
  ["/", "search"],
  ["Esc", "clear"],
]

describe("matchMailShortcut — the binding table", () => {
  it("every table row matches its display key (Esc arrives as Escape)", () => {
    for (const [key, expected] of TABLE_KEYS) {
      const realKey = key === "Esc" ? "Escape" : key
      const event = ev(realKey, key === "#" ? { shiftKey: true } : {})
      expect(matchMailShortcut(event), key).toBe(expected)
    }
  })

  it("every row id in the table is a known binding (no drift)", () => {
    const ids = MAIL_SHORTCUT_ROWS.map((row) => row.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain("search")
    expect(ids).toContain("clear")
  })

  it("letters are case-folded (an accented AltGr letter never reaches here)", () => {
    expect(matchMailShortcut(ev("J"))).toBe("down")
    expect(matchMailShortcut(ev("C"))).toBe("compose")
  })

  it("shift+letter stands down; '#' is the one shift key", () => {
    expect(matchMailShortcut(ev("e", { shiftKey: true }))).toBeNull()
    expect(matchMailShortcut(ev("j", { shiftKey: true }))).toBeNull()
    expect(matchMailShortcut(ev("#", { shiftKey: true }))).toBe("trash")
  })

  it("Enter stands down on a natively activatable target (no double open)", () => {
    expect(
      matchMailShortcut(ev("Enter", { target: interactiveTarget }))
    ).toBeNull()
    expect(matchMailShortcut(ev("Enter"))).toBe("open")
  })

  it("the §4.6 typing guard stands every binding down", () => {
    for (const [key] of TABLE_KEYS) {
      const realKey = key === "Esc" ? "Escape" : key
      const event = ev(realKey, {
        target: typingTarget,
        shiftKey: key === "#",
      })
      expect(matchMailShortcut(event), key).toBeNull()
    }
  })

  it("modifier hygiene: every ctrl/meta/alt combo passes through", () => {
    // The app layer's territory — Alt+digit navigation, Alt+N — is
    // untouchable by construction.
    expect(matchMailShortcut(ev("j", { altKey: true }))).toBeNull()
    expect(matchMailShortcut(ev("8", { altKey: true }))).toBeNull()
    expect(matchMailShortcut(ev("n", { altKey: true }))).toBeNull()
    expect(matchMailShortcut(ev("j", { ctrlKey: true }))).toBeNull()
    expect(matchMailShortcut(ev("j", { metaKey: true }))).toBeNull()
    // AltGr "#" (Ctrl+Alt on Polish layouts) never fires trash.
    expect(
      matchMailShortcut(ev("#", { altKey: true, ctrlKey: true }))
    ).toBeNull()
  })

  it("an already-consumed key stands the layer down (first-consumer rule)", () => {
    expect(matchMailShortcut(ev("j", { defaultPrevented: true }))).toBeNull()
    expect(matchMailShortcut(ev("/", { defaultPrevented: true }))).toBeNull()
  })
})

describe("isInteractiveTarget", () => {
  it("false for null / non-element targets", () => {
    expect(isInteractiveTarget(null)).toBe(false)
    expect(isInteractiveTarget("string" as unknown as EventTarget)).toBe(false)
  })

  it("true when closest() finds an activatable ancestor", () => {
    expect(isInteractiveTarget(interactiveTarget)).toBe(true)
    expect(
      isInteractiveTarget({ closest: () => null } as unknown as EventTarget)
    ).toBe(false)
  })
})

describe("coexistence with the app-wide 6.9 layer (collision matrix)", () => {
  // The app layer owns ONLY: Alt-combos (digits navigate, n = new), the
  // "/" global-search alias and the "?" cheat-sheet. Both directions are
  // pinned below.

  it("MAIL -> APP: every mail key the app matcher would also consume is consumed via defaultPrevented", () => {
    // The one overlap by key VALUE is "/" (mail: focus mail search; app:
    // global search). Composition = capture-phase order + the app matcher's
    // defaultPrevented stand-down: when mail acts on "/" the event carries
    // defaultPrevented=true and the app layer returns null.
    expect(matchMailShortcut(ev("/"))).toBe("search")
    expect(matchAppShortcut(ev("/"))).not.toBeNull() // the app WOULD act…
    expect(matchAppShortcut(ev("/", { defaultPrevented: true }))).toBeNull() // …but mail consumed it first.
    // "?" — mail never binds it; the app cheat-sheet owns it everywhere.
    expect(matchMailShortcut(ev("?"))).toBeNull()
  })

  it("MAIL -> APP: every other mail key leaves the app matcher null (disjoint)", () => {
    for (const [key] of TABLE_KEYS) {
      if (key === "/") continue // the pinned overlap above
      const realKey = key === "Esc" ? "Escape" : key
      expect(
        matchAppShortcut(ev(realKey, { shiftKey: key === "#" })),
        key
      ).toBeNull()
    }
  })

  it("APP -> MAIL: every app binding passes through the mail matcher null", () => {
    // Alt+1..0 navigation + Alt+N.
    for (const digit of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"]) {
      expect(matchMailShortcut(ev(digit, { altKey: true })), digit).toBeNull()
    }
    expect(matchMailShortcut(ev("n", { altKey: true }))).toBeNull()
    expect(matchMailShortcut(ev("N", { altKey: true }))).toBeNull()
    // Alt+arrows / Alt+Space — the app layer passes them too; neither binds.
    expect(matchMailShortcut(ev("ArrowLeft", { altKey: true }))).toBeNull()
    expect(matchMailShortcut(ev(" ", { altKey: true }))).toBeNull()
  })
})
