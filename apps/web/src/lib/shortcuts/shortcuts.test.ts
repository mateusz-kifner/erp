// shortcuts.test.ts — the 6.9 proof bar's "collision matrix test": every
// app-wide binding (Alt+1…Alt+0 navigation, Alt+N new, "/" search, "?"
// help), the §4.6 typing-context guard, the modifier hygiene (Ctrl/Cmd
// never bound; Alt+arrows/F-keys/other letters pass through), AND the
// coexistence matrix against the SVG editor's scoped set — the editor's
// REAL handler (createEditorStore + createDefaultToolRegistry, the same
// fixtures as its own shortcuts.test.ts) runs the editor-owned keys, the
// app matcher runs the global-owned keys, and the two consumed sets are
// proven disjoint.
import { describe, expect, it } from "vitest"
import {
  createDefaultStyle,
  createDefaultToolRegistry,
  createEditorStore,
  IDENTITY_MATRIX,
} from "@bluevoid/svg-editor"
import type { RectShape } from "@bluevoid/svg-editor"
import { getDictionary } from "@bluevoid/i18n"

import {
  handleEditorShortcut,
  type ShortcutKeyEvent as EditorKeyEvent,
} from "@/page-components/erp/svg-editor/shortcuts"
import {
  isTypingTarget,
  matchAppShortcut,
  NAVIGATION_TARGETS,
  type AppShortcutKeyEvent,
} from "./shortcuts"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A synthetic keypress — the matcher reads exactly these fields. */
function key(
  k: string,
  mods: Partial<Omit<AppShortcutKeyEvent, "key">> = {}
): AppShortcutKeyEvent {
  return {
    key: k,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    defaultPrevented: false,
    ...mods,
  }
}

/** Every Alt+digit navigation keypress, in table order. */
const NAV_KEYPRESSES = NAVIGATION_TARGETS.map((target) =>
  key(target.digit, { altKey: true })
)

/** Every keypress the app layer binds (the global-owned set). */
const GLOBAL_KEYPRESSES: readonly AppShortcutKeyEvent[] = [
  ...NAV_KEYPRESSES,
  key("n", { altKey: true }),
  key("N", { altKey: true }),
  key("/"),
  key("?", { shiftKey: true }),
]

/** The editor's owned set (S11's §2 #13 + §2.1.1) — bare keys, no Alt. */
const EDITOR_KEYS: readonly string[] = [
  "v",
  "r",
  "c",
  "l",
  "V",
  "R",
  "C",
  "L",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Delete",
  "Backspace",
  "Escape",
  "+",
  "=",
  "-",
  "0",
]

/** The same keypress for the editor's structural event type. */
function editorKey(
  k: string,
  mods: Partial<Omit<EditorKeyEvent, "key">> = {}
): EditorKeyEvent {
  return {
    key: k,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    ...mods,
  }
}

// ---------------------------------------------------------------------------
// The binding table
// ---------------------------------------------------------------------------

describe("matchAppShortcut — navigation (Alt+digit)", () => {
  it("maps every table digit to its section href", () => {
    for (const target of NAVIGATION_TARGETS) {
      const binding = matchAppShortcut(key(target.digit, { altKey: true }))
      expect(binding).toEqual({ kind: "goto", target })
    }
  })

  it("has exactly the ten operator sections, digits 1-9 + 0, unique hrefs", () => {
    expect(NAVIGATION_TARGETS.map((t) => t.digit)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "0",
    ])
    expect(new Set(NAVIGATION_TARGETS.map((t) => t.href)).size).toBe(10)
    expect(NAVIGATION_TARGETS.map((t) => t.href)).toEqual([
      "/erp/task",
      "/erp/customer",
      "/erp/order",
      "/erp/product",
      "/erp/expense",
      "/erp/calendar",
      "/erp/chat",
      "/erp/email",
      "/erp/settings",
      "/erp/svg-editor",
    ])
  })

  it("resolves every section label in BOTH locales (en+pl parity, non-empty)", () => {
    for (const locale of ["en", "pl"] as const) {
      const t = getDictionary(locale)
      for (const target of NAVIGATION_TARGETS) {
        expect(target.label(t)).toBeTruthy()
      }
    }
  })

  it("Shift+Alt+digit still navigates (the digits are layout-stable)", () => {
    const binding = matchAppShortcut(key("1", { altKey: true, shiftKey: true }))
    expect(binding).toEqual({
      kind: "goto",
      target: NAVIGATION_TARGETS[0],
    })
  })
})

describe("matchAppShortcut — commands", () => {
  it("Alt+N and Alt+n both resolve the new command (case-insensitive)", () => {
    expect(matchAppShortcut(key("n", { altKey: true }))).toEqual({
      kind: "command",
      id: "new",
    })
    expect(matchAppShortcut(key("N", { altKey: true }))).toEqual({
      kind: "command",
      id: "new",
    })
  })

  it("an accented AltGr letter never matches (Polish-layout safe)", () => {
    // AltGr+n on a PL layout yields "ń" — altKey alone, no ctrl (some
    // layouts report AltGr as alt only); toLowerCase("ń") !== "n".
    expect(matchAppShortcut(key("ń", { altKey: true }))).toBeNull()
    // The AltGr-as-Ctrl+Alt report lands in the ctrl/meta rule anyway.
    expect(
      matchAppShortcut(key("ń", { altKey: true, ctrlKey: true }))
    ).toBeNull()
  })

  it('bare "/" resolves the search command', () => {
    expect(matchAppShortcut(key("/"))).toEqual({
      kind: "command",
      id: "search",
    })
  })

  it('bare "?" (Shift+/) resolves the help command', () => {
    expect(matchAppShortcut(key("?", { shiftKey: true }))).toEqual({
      kind: "command",
      id: "help",
    })
  })
})

// ---------------------------------------------------------------------------
// The guard + hygiene rules
// ---------------------------------------------------------------------------

describe("matchAppShortcut — typing guard (§4.6)", () => {
  const INPUT_LIKE: readonly EventTarget[] = [
    document.createElement("input"),
    document.createElement("textarea"),
    document.createElement("select"),
  ]

  it("stands down from EVERY binding inside input/textarea/select", () => {
    for (const target of INPUT_LIKE) {
      expect(isTypingTarget(target)).toBe(true)
      for (const e of GLOBAL_KEYPRESSES) {
        expect(matchAppShortcut({ ...e, target })).toBeNull()
      }
    }
  })

  it("stands down inside contenteditable (attribute AND property paths)", () => {
    const byAttribute = document.createElement("div")
    byAttribute.setAttribute("contenteditable", "true")
    const plaintext = document.createElement("div")
    plaintext.setAttribute("contenteditable", "plaintext-only")
    const optedOut = document.createElement("div")
    optedOut.setAttribute("contenteditable", "false")
    // jsdom implements neither the property nor the getter (the editor's
    // S11 finding) — the attribute path is the exact one; the property
    // path is pinned via a manual override below.
    expect(isTypingTarget(byAttribute)).toBe(true)
    expect(isTypingTarget(plaintext)).toBe(true)
    expect(isTypingTarget(optedOut)).toBe(false) // "false" opts out
    const propEditable = document.createElement("div")
    Object.defineProperty(propEditable, "isContentEditable", { value: true })
    expect(isTypingTarget(propEditable)).toBe(true)
    for (const e of GLOBAL_KEYPRESSES) {
      expect(matchAppShortcut({ ...e, target: byAttribute })).toBeNull()
      expect(matchAppShortcut({ ...e, target: propEditable })).toBeNull()
    }
  })

  it("fires outside typing surfaces (button, plain div, body, null)", () => {
    const button = document.createElement("button")
    const div = document.createElement("div")
    for (const target of [button, div, document.body, null]) {
      expect(isTypingTarget(target)).toBe(false)
      expect(
        matchAppShortcut(key("2", { altKey: true, target }))
      ).not.toBeNull()
    }
  })
})

describe("matchAppShortcut — modifier hygiene", () => {
  it("returns null for EVERY ctrl/meta combo (the app binds no Ctrl/Cmd)", () => {
    const ctrlCombos: readonly AppShortcutKeyEvent[] = [
      key("1", { ctrlKey: true }),
      key("0", { ctrlKey: true }),
      key("n", { ctrlKey: true }),
      key("k", { ctrlKey: true }), // the Header search's mantine binding
      key("s", { ctrlKey: true }),
      key("z", { ctrlKey: true }),
      key("y", { ctrlKey: true }),
      key("/", { ctrlKey: true }),
      key("1", { metaKey: true }),
      key("n", { metaKey: true }),
      key("k", { metaKey: true }),
      key("z", { metaKey: true }),
    ]
    for (const e of ctrlCombos) {
      expect(matchAppShortcut(e)).toBeNull()
    }
  })

  it("returns null for Alt+arrows (browser history), Space, Enter, Tab, F-keys", () => {
    const altCombos: readonly AppShortcutKeyEvent[] = [
      key("ArrowLeft", { altKey: true }),
      key("ArrowRight", { altKey: true }),
      key("ArrowUp", { altKey: true }),
      key("ArrowDown", { altKey: true }),
      key(" ", { altKey: true }),
      key("Enter", { altKey: true }),
      key("Tab", { altKey: true }),
      key("F4", { altKey: true }),
      key("F12", { altKey: true }),
    ]
    for (const e of altCombos) {
      expect(matchAppShortcut(e)).toBeNull()
    }
  })

  it("returns null for Alt+other letters (only Alt+N is bound)", () => {
    for (const k of ["a", "s", "q", "v", "r", "c", "l", "m", "x", "z"]) {
      expect(matchAppShortcut(key(k, { altKey: true }))).toBeNull()
      expect(
        matchAppShortcut(key(k.toUpperCase(), { altKey: true }))
      ).toBeNull()
    }
  })

  it("returns null for unmodified keys other than / and ?", () => {
    for (const k of ["n", "N", "s", "k", "v", "1", "0", "Enter", "Escape"]) {
      expect(matchAppShortcut(key(k))).toBeNull()
    }
  })
})

describe("matchAppShortcut — defaultPrevented coexistence rule", () => {
  it("stands down when another layer already consumed the key", () => {
    for (const e of GLOBAL_KEYPRESSES) {
      expect(matchAppShortcut({ ...e, defaultPrevented: true })).toBeNull()
    }
  })
})

// ---------------------------------------------------------------------------
// The collision matrix — the editor's REAL handler vs the app matcher
// ---------------------------------------------------------------------------

describe("collision matrix — SVG editor scoped set vs the app-wide layer", () => {
  it("the editor consumes its own bare keys; the app matcher ignores ALL of them", () => {
    for (const k of EDITOR_KEYS) {
      // A FRESH seeded store per key: Delete removes the shape (the next
      // selection-gated key would see an empty selection), and select()
      // filters against LIVE shape ids (commands.ts) — so every key is
      // tested against a live selection, the strongest form of the matrix.
      const facade = createEditorStore()
      const registry = createDefaultToolRegistry()
      const shape: RectShape = {
        id: "r1",
        kind: "rect",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      }
      facade.commands.dispatch({ type: "add-shape", shape })
      facade.commands.select(["r1"])
      // Editor side: the scoped set is consumed (the editor's own contract).
      expect(handleEditorShortcut(facade, registry, editorKey(k))).toBe(true)
      // App side: the same keypress is NOT the app layer's (bare key).
      expect(matchAppShortcut(key(k))).toBeNull()
      // ...and with Shift too (the editor lowercases tool keys; Shift+V is
      // still the editor's, still not the app's).
      expect(matchAppShortcut(key(k, { shiftKey: true }))).toBeNull()
    }
  })

  it("the editor passes EVERY app-wide binding through unconsumed", () => {
    const facade = createEditorStore()
    const registry = createDefaultToolRegistry()
    for (const e of GLOBAL_KEYPRESSES) {
      expect(
        handleEditorShortcut(
          facade,
          registry,
          editorKey(e.key, {
            altKey: e.altKey,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            shiftKey: e.shiftKey,
          })
        )
      ).toBe(false)
    }
  })

  it("Alt+editor-letter keys belong to NEITHER layer (both stand down)", () => {
    // The editor's recorded rule: Alt is never consumed (AltGr). The app
    // matcher binds Alt+digits + Alt+N only — Alt+V/R/C/L is nobody's.
    const facade = createEditorStore()
    const registry = createDefaultToolRegistry()
    for (const k of ["v", "r", "c", "l", "V", "R", "C", "L"]) {
      expect(
        handleEditorShortcut(facade, registry, editorKey(k, { altKey: true }))
      ).toBe(false)
      expect(matchAppShortcut(key(k, { altKey: true }))).toBeNull()
    }
  })

  it("the editor's Ctrl+Z/Y stay the editor's; the app never touches Ctrl", () => {
    const facade = createEditorStore()
    const registry = createDefaultToolRegistry()
    expect(
      handleEditorShortcut(facade, registry, editorKey("z", { ctrlKey: true }))
    ).toBe(true)
    expect(
      handleEditorShortcut(
        facade,
        registry,
        editorKey("z", { metaKey: true, shiftKey: true })
      )
    ).toBe(true)
    expect(matchAppShortcut(key("z", { ctrlKey: true }))).toBeNull()
    expect(matchAppShortcut(key("z", { metaKey: true }))).toBeNull()
  })

  it("the editor's typing guard mirrors the app's on the same surfaces", () => {
    const facade = createEditorStore()
    const registry = createDefaultToolRegistry()
    const input = document.createElement("input")
    // Both layers stand down inside a text-entry surface — one guard
    // semantics, two copies (the duplication rationale: the 6.9 report).
    expect(
      handleEditorShortcut(facade, registry, editorKey("v", { target: input }))
    ).toBe(false)
    expect(matchAppShortcut(key("v", { target: input }))).toBeNull()
    expect(isTypingTarget(input)).toBe(true)
  })
})
