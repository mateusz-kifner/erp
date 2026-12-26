// @vitest-environment jsdom
// shortcuts.test.ts — the §7-S11 proof bar's "shortcut matrix test":
// every §2 #13 binding (tools V/R/C/L, Delete/Backspace, Escape fallback,
// arrows nudge 1/10 px, Ctrl/Cmd+Z/Shift+Z/Y, zoom +/=/- /0), the §4.6
// typing-context guard, the modifier hygiene (Ctrl+R passes through), and
// the nudge's world-space composition + one-undo-entry-per-keypress rule.
//
// The handler is PURE (facade in, boolean out — no DOM events), so the
// whole matrix runs on plain fixtures; the seam wiring (tool-first chain,
// preventDefault) is pinned in SvgCanvas.test.tsx.
import { describe, expect, it } from "vitest"
import {
  createDefaultStyle,
  createDefaultToolRegistry,
  createEditorStore,
  ELLIPSE_TOOL_ID,
  IDENTITY_MATRIX,
  LINE_TOOL_ID,
  mul,
  RECT_TOOL_ID,
  SELECT_TOOL_ID,
  ToolRegistry,
  translate,
} from "../index"
import type { EditorStoreFacade, RectShape } from "../index"

import {
  centeredPan,
  handleEditorShortcut,
  isTypingTarget,
  resetZoomView,
  zoomByStep,
  ZOOM_STEP_IN_FACTOR,
  ZOOM_STEP_OUT_FACTOR,
  type ShortcutKeyEvent,
} from "./shortcuts"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function setup(): { facade: EditorStoreFacade; registry: ToolRegistry } {
  return { facade: createEditorStore(), registry: createDefaultToolRegistry() }
}

/** A synthetic keypress — the handler reads exactly these fields. */
function key(
  k: string,
  mods: Partial<Omit<ShortcutKeyEvent, "key">> = {}
): ShortcutKeyEvent {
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

function rectShape(overrides: Partial<RectShape> = {}): RectShape {
  return {
    id: "r1",
    kind: "rect",
    x: 100,
    y: 100,
    width: 100,
    height: 100,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  }
}

function withSelection(facade: EditorStoreFacade, ...ids: string[]): void {
  facade.commands.select(ids)
}

function press(
  facade: EditorStoreFacade,
  registry: ToolRegistry,
  e: ShortcutKeyEvent
): boolean {
  return handleEditorShortcut(facade, registry, e)
}

// ---------------------------------------------------------------------------
// 1. isTypingTarget (§4.6 guard)
// ---------------------------------------------------------------------------

describe("isTypingTarget (§4.6)", () => {
  it("flags input/textarea/select/contenteditable", () => {
    const input = document.createElement("input")
    const textarea = document.createElement("textarea")
    const select = document.createElement("select")
    // jsdom implements NEITHER the contentEditable property NOR
    // isContentEditable (verified) — setAttribute is the exact-fidelity
    // fixture (the same attribute a real browser reads).
    const editable = document.createElement("div")
    editable.setAttribute("contenteditable", "true")
    expect(isTypingTarget(input)).toBe(true)
    expect(isTypingTarget(textarea)).toBe(true)
    expect(isTypingTarget(select)).toBe(true)
    expect(isTypingTarget(editable)).toBe(true)
  })

  it("passes through everything else (svg, div, null)", () => {
    expect(isTypingTarget(document.createElement("svg"))).toBe(false)
    expect(isTypingTarget(document.createElement("div"))).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })

  it('contenteditable="false" is NOT a typing target (attribute is exact)', () => {
    const el = document.createElement("div")
    el.setAttribute("contenteditable", "false")
    expect(isTypingTarget(el)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 2. Tool keys — V/R/C/L (§2 #13)
// ---------------------------------------------------------------------------

describe("handleEditorShortcut: tools", () => {
  it.each([
    ["v", SELECT_TOOL_ID],
    ["r", RECT_TOOL_ID],
    ["c", ELLIPSE_TOOL_ID],
    ["l", LINE_TOOL_ID],
  ] as const)("'%s' switches to %s", (k, expected) => {
    const { facade, registry } = setup()
    expect(press(facade, registry, key(k))).toBe(true)
    expect(facade.store.getSnapshot().activeToolId).toBe(expected)
  })

  it("is case-insensitive ('R' with shift works too)", () => {
    const { facade, registry } = setup()
    expect(press(facade, registry, key("R", { shiftKey: true }))).toBe(true)
    expect(facade.store.getSnapshot().activeToolId).toBe(RECT_TOOL_ID)
  })

  it("never switches to a tool the registry does not hold", () => {
    const { facade } = setup()
    const empty = new ToolRegistry()
    expect(press(facade, empty, key("r"))).toBe(false)
    expect(facade.store.getSnapshot().activeToolId).toBe(SELECT_TOOL_ID)
  })
})

// ---------------------------------------------------------------------------
// 3. Delete / Backspace / Escape fallback
// ---------------------------------------------------------------------------

describe("handleEditorShortcut: delete + escape", () => {
  it.each(["Delete", "Backspace"])("%s removes the selection", (k) => {
    const { facade, registry } = setup()
    facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    withSelection(facade, "r1")
    expect(press(facade, registry, key(k))).toBe(true)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
  })

  it("delete with an empty selection is NOT consumed", () => {
    const { facade, registry } = setup()
    expect(press(facade, registry, key("Delete"))).toBe(false)
    expect(press(facade, registry, key("Backspace"))).toBe(false)
  })

  it("Escape fallback deselects (non-select tool case)", () => {
    const { facade, registry } = setup()
    facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    facade.commands.setTool(RECT_TOOL_ID) // no onKeyDown → global gets Escape
    withSelection(facade, "r1")
    expect(press(facade, registry, key("Escape"))).toBe(true)
    expect(facade.store.getSnapshot().selection).toEqual([])
  })

  it("Escape with nothing selected is NOT consumed", () => {
    const { facade, registry } = setup()
    expect(press(facade, registry, key("Escape"))).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 4. Arrow nudge — 1 px / Shift 10 px, world-space composition
// ---------------------------------------------------------------------------

describe("handleEditorShortcut: arrow nudge", () => {
  it.each([
    ["ArrowRight", [1, 0]],
    ["ArrowLeft", [-1, 0]],
    ["ArrowDown", [0, 1]],
    ["ArrowUp", [0, -1]],
  ] as const)("%s moves 1 px in the right direction", (k, [dx, dy]) => {
    const { facade, registry } = setup()
    facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    withSelection(facade, "r1")
    expect(press(facade, registry, key(k))).toBe(true)
    expect(facade.store.getSnapshot().document.shapes[0]?.transform).toEqual(
      mul(translate(dx, dy), IDENTITY_MATRIX)
    )
  })

  it("Shift+arrow moves 10 px", () => {
    const { facade, registry } = setup()
    facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    withSelection(facade, "r1")
    expect(press(facade, registry, key("ArrowDown", { shiftKey: true }))).toBe(
      true
    )
    expect(facade.store.getSnapshot().document.shapes[0]?.transform).toEqual(
      mul(translate(0, 10), IDENTITY_MATRIX)
    )
  })

  it("composes OVER the shape's own transform (world space)", () => {
    const { facade, registry } = setup()
    // A shape imported/restored with translate(5, 5) baked in: the nudge
    // must land ON TOP (mul(a, b) applies b first — translate(1,0) after
    // translate(5,5) = translate(6,5)), never inside it.
    facade.commands.dispatch({
      type: "add-shape",
      shape: rectShape({ transform: translate(5, 5) }),
    })
    withSelection(facade, "r1")
    press(facade, registry, key("ArrowRight"))
    expect(facade.store.getSnapshot().document.shapes[0]?.transform).toEqual(
      translate(6, 5)
    )
  })

  it("nudges the WHOLE selection in ONE dispatch → ONE undo entry", () => {
    const { facade, registry } = setup()
    facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    facade.commands.dispatch({
      type: "add-shape",
      shape: rectShape({ id: "r2", x: 300 }),
    })
    withSelection(facade, "r1", "r2")
    expect(press(facade, registry, key("ArrowRight"))).toBe(true)
    // ONE keypress, ONE undo step restores BOTH shapes (recorded: nudge is
    // non-transient — transient coalescing belongs to pointer gestures).
    facade.commands.undo()
    for (const shape of facade.store.getSnapshot().document.shapes) {
      expect(shape.transform).toEqual(IDENTITY_MATRIX)
    }
  })

  it("arrows with an empty selection are NOT consumed", () => {
    const { facade, registry } = setup()
    expect(press(facade, registry, key("ArrowRight"))).toBe(false)
    expect(press(facade, registry, key("ArrowUp", { shiftKey: true }))).toBe(
      false
    )
  })
})

// ---------------------------------------------------------------------------
// 5. Undo / redo chords — Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y
// ---------------------------------------------------------------------------

describe("handleEditorShortcut: undo/redo", () => {
  it("Ctrl+Z undoes, Ctrl+Shift+Z redoes, Ctrl+Y redoes too", () => {
    const { facade, registry } = setup()
    facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    expect(press(facade, registry, key("z", { ctrlKey: true }))).toBe(true)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
    expect(
      press(facade, registry, key("Z", { ctrlKey: true, shiftKey: true }))
    ).toBe(true)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(1)
    // Ctrl+Y is a redo chord — a FRESH undo entry proves it fires (the
    // previous redo already drained the stack).
    facade.commands.dispatch({
      type: "add-shape",
      shape: rectShape({ id: "r2", x: 300 }),
    })
    expect(press(facade, registry, key("z", { ctrlKey: true }))).toBe(true)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(1)
    expect(press(facade, registry, key("y", { ctrlKey: true }))).toBe(true)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(2)
  })

  it("Cmd+Z (metaKey) works — macOS parity", () => {
    const { facade, registry } = setup()
    facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    expect(press(facade, registry, key("z", { metaKey: true }))).toBe(true)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
  })

  it("other Ctrl combos pass through — Ctrl+R is the browser reload", () => {
    const { facade, registry } = setup()
    // Ctrl+R must NOT switch to the rect tool (and must not be consumed —
    // the browser owns the reload).
    expect(press(facade, registry, key("r", { ctrlKey: true }))).toBe(false)
    expect(facade.store.getSnapshot().activeToolId).toBe(SELECT_TOOL_ID)
    expect(press(facade, registry, key("r", { metaKey: true }))).toBe(false)
    expect(press(facade, registry, key("r", { altKey: true }))).toBe(false)
    expect(facade.store.getSnapshot().activeToolId).toBe(SELECT_TOOL_ID)
  })
})

// ---------------------------------------------------------------------------
// 6. Zoom keys — +/=/- /0 (§2.1.1)
// ---------------------------------------------------------------------------

describe("handleEditorShortcut: zoom keys", () => {
  it("+ and = zoom in by the shared step; - steps out; 0 resets", () => {
    const { facade, registry } = setup()
    expect(press(facade, registry, key("+"))).toBe(true)
    expect(facade.store.getSnapshot().view.zoom).toBeCloseTo(
      ZOOM_STEP_IN_FACTOR
    )
    expect(press(facade, registry, key("="))).toBe(true)
    expect(facade.store.getSnapshot().view.zoom).toBeCloseTo(
      ZOOM_STEP_IN_FACTOR ** 2
    )
    expect(press(facade, registry, key("-"))).toBe(true)
    expect(facade.store.getSnapshot().view.zoom).toBeCloseTo(
      ZOOM_STEP_IN_FACTOR
    )
    // Pan drift first — 0 must clear it all (§2.1.1's reset).
    facade.commands.setView({ panX: 40, panY: -25 })
    expect(press(facade, registry, key("0"))).toBe(true)
    expect(facade.store.getSnapshot().view).toMatchObject({
      zoom: 1,
      panX: 0,
      panY: 0,
    })
  })

  it("zoomByStep/resetZoomView are the cluster's shared implementation", () => {
    const { facade } = setup()
    zoomByStep(facade, ZOOM_STEP_OUT_FACTOR)
    expect(facade.store.getSnapshot().view.zoom).toBeCloseTo(
      ZOOM_STEP_OUT_FACTOR
    )
    resetZoomView(facade)
    expect(facade.store.getSnapshot().view).toMatchObject({
      zoom: 1,
      panX: 0,
      panY: 0,
    })
  })
})

// ---------------------------------------------------------------------------
// 6b. Viewport-aware zoom/reset (TODO 6.14a — the pane IS the viewport, so
// the anchor and the reset center the page in the MEASURED pane)
// ---------------------------------------------------------------------------

describe("viewport-aware zoom/reset (TODO 6.14a)", () => {
  const VIEWPORT = { width: 1200, height: 800 }

  it("centeredPan centers the canvas in the viewport at zoom 1", () => {
    const [panX, panY] = centeredPan(
      { width: 800, height: 600 },
      1,
      VIEWPORT
    )
    expect(panX).toBe(800 / 2 - 1200 / 2) // -200
    expect(panY).toBe(600 / 2 - 800 / 2) // -100
  })

  it("reset re-centers the page in the measured viewport", () => {
    const { facade } = setup()
    facade.commands.setView({ zoom: 2, panX: 40, panY: -25 })
    resetZoomView(facade, VIEWPORT)
    const { view } = facade.store.getSnapshot()
    expect(view.zoom).toBe(1)
    // Centered: canvas center (400,300) == viewport center in user space.
    expect(view.panX + VIEWPORT.width / 2).toBeCloseTo(800 / 2, 9)
    expect(view.panY + VIEWPORT.height / 2).toBeCloseTo(600 / 2, 9)
  })

  it("reset without a viewport keeps the pre-6.14a {1,0,0}", () => {
    const { facade } = setup()
    facade.commands.setView({ zoom: 2, panX: 40, panY: -25 })
    resetZoomView(facade)
    expect(facade.store.getSnapshot().view).toMatchObject({
      zoom: 1,
      panX: 0,
      panY: 0,
    })
  })

  it("zoomByStep anchors at the viewport center when measured", () => {
    const { facade } = setup()
    // Pan the canvas off-center first: canvas center is no longer the screen
    // center, so the anchor choice is observable.
    facade.commands.setView({ panX: 0, panY: 0 })
    zoomByStep(facade, ZOOM_STEP_IN_FACTOR, VIEWPORT)
    const { view } = facade.store.getSnapshot()
    // Viewport center in user space at zoom 1 is (600,400) and must stay
    // put: panX' = 600 − 600/1.25 = 120 (same for y: 400 − 320 = 80).
    expect(view.zoom).toBeCloseTo(ZOOM_STEP_IN_FACTOR, 9)
    expect(view.panX).toBeCloseTo(120, 9)
    expect(view.panY).toBeCloseTo(80, 9)
  })

  it("the 0 key routes through the viewport-aware reset", () => {
    const { facade, registry } = setup()
    facade.commands.setView({ zoom: 2, panX: 40, panY: -25 })
    expect(
      handleEditorShortcut(facade, registry, key("0"), VIEWPORT)
    ).toBe(true)
    const { view } = facade.store.getSnapshot()
    expect(view.zoom).toBe(1)
    expect(view.panX + VIEWPORT.width / 2).toBeCloseTo(800 / 2, 9)
    expect(view.panY + VIEWPORT.height / 2).toBeCloseTo(600 / 2, 9)
  })
})

// ---------------------------------------------------------------------------
// 7. Typing guard at the handler level (S8's numeric fields ride on this)
// ---------------------------------------------------------------------------

describe("handleEditorShortcut: typing guard", () => {
  it("every binding stands down inside an input (even Delete)", () => {
    const { facade, registry } = setup()
    facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    withSelection(facade, "r1")
    const input = document.createElement("input")
    for (const e of [
      key("r"),
      key("Delete"),
      key("ArrowRight"),
      key("+"),
      key("z", { ctrlKey: true }),
    ]) {
      expect(press(facade, registry, { ...e, target: input })).toBe(false)
    }
    // Nothing fired: tool unchanged, shape intact, zoom untouched.
    expect(facade.store.getSnapshot().activeToolId).toBe(SELECT_TOOL_ID)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(1)
    expect(facade.store.getSnapshot().view.zoom).toBe(1)
  })

  it("contenteditable targets are guarded too", () => {
    const { facade, registry } = setup()
    const editable = document.createElement("div")
    editable.setAttribute("contenteditable", "true")
    expect(press(facade, registry, { ...key("v"), target: editable })).toBe(
      false
    )
  })
})

// ---------------------------------------------------------------------------
// 8. Unhandled keys are never consumed
// ---------------------------------------------------------------------------

describe("handleEditorShortcut: passthrough", () => {
  it("unrelated keys return false (the caller keeps defaults)", () => {
    const { facade, registry } = setup()
    expect(press(facade, registry, key("q"))).toBe(false)
    expect(press(facade, registry, key("Tab"))).toBe(false)
    expect(press(facade, registry, key("Enter"))).toBe(false)
    expect(press(facade, registry, key("F5"))).toBe(false)
  })
})
