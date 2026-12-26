// @vitest-environment jsdom
// SvgCanvas tests (step 6.8, stage S6 — the §7-S6 proof bar).
//
// Proven here, item by item:
//   - viewBox correctness: pan/zoom state → viewBox attribute (3-decimal
//     rounded, the shared §4.1 discipline).
//   - the canvas re-renders through the bridge hook: plain-TS store
//     mutations (no React involvement) drive the DOM.
//   - zoom-correct CTM injection (§8.15 pin): a synthetic zoomed/offset
//     getScreenCTM maps screen→user once per gesture — a screen click
//     selects the shape under the VISUAL cursor, not the raw-coords one.
//   - overlays render FROM STATE + the tool contract: marquee/draft chrome
//     appears mid-gesture (the sink repaints synchronously) and is gone
//     after pointerup; the committed shape lands in the shapes group.
//   - wheel zoom pins the doc point under the cursor; space-drag pans and
//     is intercepted BEFORE the tool (no draft); Escape cancels a draft;
//     the zoom cluster steps 1.25×/0.8× anchored at the viewport center.
//   - the 6.14d right-click gate: an unselected hit replaces the
//     selection, a selected hit or a miss keeps it, and a miss with no
//     selection suppresses the menu (preventDefault → Radix skips open).
//
// jsdom facts this file works around (all verified, §1.3):
//   - NO PointerEvent → firePointer dispatches a MouseEvent with a
//     defineProperty'd pointerId (React's pointer plugins read it off the
//     native event).
//   - NO getScreenCTM → stubbed per test (the matrix IS the gesture state).
//   - setPointerCapture/hasPointerCapture/releasePointerCapture are stubbed
//     in src/test-setup.ts (S6 addition, packages/ui pattern).
//   - WheelEvent + KeyboardEvent exist; window keydown/keyup carry Space.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  createDefaultStyle,
  createDefaultToolRegistry,
  createEditorStore,
  IDENTITY_MATRIX,
  RECT_TOOL_ID,
} from "../index"
import type { EditorStoreFacade, RectShape } from "../index"

import { SvgCanvas } from "./SvgCanvas"
import { centeredPan } from "./shortcuts"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

afterEach(() => {
  cleanup()
})

const CANVAS_SELECTOR = 'svg[aria-label="SVG editor canvas"]'

interface Setup {
  facade: EditorStoreFacade
  svgEl: SVGSVGElement
  container: HTMLElement
}

function setup(options: { tool?: string; shapes?: RectShape[] } = {}): Setup {
  const facade = createEditorStore()
  if (options.tool !== undefined) facade.commands.setTool(options.tool)
  for (const shape of options.shapes ?? []) {
    facade.commands.dispatch({ type: "add-shape", shape })
  }
  const utils = render(
    <SvgCanvas facade={facade} registry={createDefaultToolRegistry()} />
  )
  const svgEl = utils.container.querySelector(CANVAS_SELECTOR)
  if (svgEl === null) throw new Error("canvas svg not rendered")
  return {
    facade,
    svgEl: svgEl as SVGSVGElement,
    container: utils.container,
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

/**
 * Stub the ONE sanctioned screen→user seam. jsdom's SVGSVGElement has no
 * getScreenCTM, so the assignment creates the own property the component
 * reads; the returned plain object carries exactly the a..f components.
 */
function stubCtm(
  svgEl: SVGSVGElement,
  m: { a: number; b: number; c: number; d: number; e: number; f: number }
): void {
  svgEl.getScreenCTM = (() => ({ ...m })) as unknown as () => DOMMatrix | null
}

const IDENTITY_CTM = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

type PointerType = "pointerdown" | "pointermove" | "pointerup" | "pointercancel"

/**
 * jsdom has NO PointerEvent — a MouseEvent with a bolted-on pointerId is
 * the honest stand-in (React reads pointerId/button/clientX/Y off the
 * native event). act() flushes the store→React→DOM pass the handlers kick.
 */
function firePointer(
  el: Element,
  type: PointerType,
  init: {
    clientX?: number
    clientY?: number
    button?: number
    pointerId?: number
    shiftKey?: boolean
    altKey?: boolean
  } = {}
): void {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    button: init.button ?? 0,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
  })
  Object.defineProperty(event, "pointerId", {
    value: init.pointerId ?? 1,
    configurable: true,
  })
  act(() => {
    el.dispatchEvent(event)
  })
}

function pressSpace(down: boolean): void {
  act(() => {
    window.dispatchEvent(
      new KeyboardEvent(down ? "keydown" : "keyup", { code: "Space" })
    )
  })
}

function fireWheel(
  svgEl: SVGSVGElement,
  init: { deltaY: number; clientX: number; clientY: number }
): void {
  const event = new WheelEvent("wheel", {
    deltaY: init.deltaY,
    clientX: init.clientX,
    clientY: init.clientY,
    bubbles: true,
    cancelable: true,
  })
  act(() => {
    svgEl.dispatchEvent(event)
  })
}

const shapeOf = (svgEl: SVGSVGElement, id: string): Element | null =>
  svgEl.querySelector(`[data-editor-shapes] [data-id="${id}"]`)

const shapesGroup = (svgEl: SVGSVGElement): Element => {
  const g = svgEl.querySelector("[data-editor-shapes]")
  if (g === null) throw new Error("shapes group missing")
  return g
}

const overlayOf = (svgEl: SVGSVGElement): Element => {
  const g = svgEl.querySelector("[data-editor-overlay]")
  if (g === null) throw new Error("overlay group missing")
  return g
}

const buttonOf = (
  container: HTMLElement,
  ariaLabelPrefix: string
): HTMLButtonElement => {
  const b = container.querySelector(`button[aria-label^="${ariaLabelPrefix}"]`)
  if (b === null) throw new Error(`button not found: ${ariaLabelPrefix}`)
  return b as HTMLButtonElement
}

const readout = (container: HTMLElement): HTMLButtonElement =>
  buttonOf(container, "Reset zoom")

const MARQUEE_FILL_SELECTOR = '[fill="rgba(37, 99, 235, 0.08)"]'

// ---------------------------------------------------------------------------
// 1. Bridge + viewBox (the §7-S6 "canvas re-renders through the bridge" item)
// ---------------------------------------------------------------------------

describe("SvgCanvas: bridge + viewBox", () => {
  it("initial viewBox is the full canvas at zoom 1 (page rect carries the size)", () => {
    const { svgEl } = setup()
    expect(svgEl.getAttribute("viewBox")).toBe("0 0 800 600")
    // 6.14a: the svg element is the viewport pane (no width/height attrs);
    // the document size lives on the renderer's page rect.
    expect(svgEl.hasAttribute("width")).toBe(false)
    expect(svgEl.hasAttribute("height")).toBe(false)
    const pageBase = svgEl.querySelector("[data-editor-page] rect")
    expect(pageBase?.getAttribute("width")).toBe("800")
    expect(pageBase?.getAttribute("height")).toBe("600")
  })

  it("viewBox tracks pan/zoom state", () => {
    const { facade, svgEl } = setup()
    act(() => {
      facade.commands.setView({ zoom: 2, panX: 10, panY: 20 })
    })
    expect(svgEl.getAttribute("viewBox")).toBe("10 20 400 300")
  })

  it("NON-REACT store mutations re-render the canvas (bridge proof)", () => {
    const { facade, svgEl } = setup()
    // The store mutates with zero React involvement — the bridge hook must
    // still drive the renderer (the §7-S6 proof item, verbatim).
    act(() => {
      facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
    })
    expect(shapeOf(svgEl, "r1")).not.toBeNull()
    act(() => {
      facade.commands.dispatch({ type: "delete-shapes", ids: ["r1"] })
    })
    expect(shapeOf(svgEl, "r1")).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// 2. Pointer plumbing — the §8.15 CTM pin
// ---------------------------------------------------------------------------

describe("SvgCanvas: pointer plumbing", () => {
  it("zoomed CTM maps screen→user once per gesture (§8.15 pin)", () => {
    // Visual truth: the rect sits at user (50,25)-(150,75). The synthetic
    // CTM (scale 2, offset e=100/f=50) puts that user point at screen
    // (200,100) — a click there must select the rect, proving the handlers
    // convert through the injected CTM instead of raw client coords.
    const { facade, svgEl } = setup({
      shapes: [rectShape({ x: 50, y: 25, width: 100, height: 50 })],
    })
    stubCtm(svgEl, { a: 2, b: 0, c: 0, d: 2, e: 100, f: 50 })
    firePointer(svgEl, "pointerdown", { clientX: 200, clientY: 100 })
    expect(facade.store.getSnapshot().selection).toEqual(["r1"])
    // Selection chrome follows: the union box + 9 handles.
    expect(overlayOf(svgEl).childElementCount).toBe(11)
    // Click without drag commits nothing.
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 100 })
    expect(shapeOf(svgEl, "r1")?.hasAttribute("transform")).toBe(false)
  })

  it("wheel zoom pins the doc point under the cursor", () => {
    const { facade, svgEl } = setup()
    stubCtm(svgEl, IDENTITY_CTM)
    fireWheel(svgEl, { deltaY: -100, clientX: 400, clientY: 300 })
    const { view } = facade.store.getSnapshot()
    // exp(+100 · 0.001) ≈ 1.105× per notch (WHEEL_ZOOM_DELTA).
    expect(view.zoom).toBeCloseTo(Math.exp(0.1), 9)
    // The doc point under the cursor is INVARIANT: with the identity stub,
    // screen (400,300) maps to user (400,300) before AND after.
    expect(view.panX + 400 / view.zoom).toBeCloseTo(400, 9)
    expect(view.panY + 300 / view.zoom).toBeCloseTo(300, 9)
  })

  it("space-drag pans and NEVER drafts (intercepts before the tool)", () => {
    const { svgEl } = setup({ tool: RECT_TOOL_ID })
    stubCtm(svgEl, IDENTITY_CTM)
    pressSpace(true)
    expect(svgEl.style.cursor).toBe("grab")
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    expect(svgEl.style.cursor).toBe("grabbing")
    firePointer(svgEl, "pointermove", { clientX: 60, clientY: 80 })
    // Grab-drag: pan' = startPan − Δuser = (0,0) − (−40,−20) = (40,20).
    expect(svgEl.getAttribute("viewBox")).toBe("40 20 800 600")
    firePointer(svgEl, "pointerup", { clientX: 60, clientY: 80 })
    // The rect tool never saw a pointer — no shape was drafted.
    expect(shapesGroup(svgEl).childElementCount).toBe(0)
    pressSpace(false)
  })

  it("pointercancel routes through the pointerup path (recorded)", () => {
    const { svgEl } = setup({ tool: RECT_TOOL_ID })
    stubCtm(svgEl, IDENTITY_CTM)
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    firePointer(svgEl, "pointercancel", { clientX: 200, clientY: 150 })
    // Same path as pointerup → the draft commits (v1 recorded judgment).
    expect(shapeOf(svgEl, "s1")).not.toBeNull()
  })
})

// ---------------------------------------------------------------------------
// 3. Overlays render from state + the tool contract (§7-S6 item 3/4)
// ---------------------------------------------------------------------------

describe("SvgCanvas: overlays", () => {
  it("marquee: chrome mid-drag, cleared after up, selection = shapesInRect", () => {
    const { facade, svgEl } = setup({ shapes: [rectShape()] })
    stubCtm(svgEl, IDENTITY_CTM)
    // Default tool = select; drag from empty canvas across the rect.
    firePointer(svgEl, "pointerdown", { clientX: 50, clientY: 50 })
    firePointer(svgEl, "pointermove", { clientX: 250, clientY: 250 })
    // The rubber-band is IN the overlay mid-gesture (sink repaints sync).
    expect(overlayOf(svgEl).querySelector(MARQUEE_FILL_SELECTOR)).not.toBeNull()
    firePointer(svgEl, "pointerup", { clientX: 250, clientY: 250 })
    // After up: marquee gone, selection committed, handles drawn.
    expect(overlayOf(svgEl).querySelector(MARQUEE_FILL_SELECTOR)).toBeNull()
    expect(facade.store.getSnapshot().selection).toEqual(["r1"])
    expect(overlayOf(svgEl).childElementCount).toBe(11)
  })

  it("draft tool: overlay mid-drag, committed to shapes after up", () => {
    const { facade, svgEl } = setup({ tool: RECT_TOOL_ID })
    stubCtm(svgEl, IDENTITY_CTM)
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    // The in-flight draft lives in the OVERLAY group with its data-id.
    const draft = overlayOf(svgEl).querySelector('[data-id="s1"]')
    expect(draft).not.toBeNull()
    expect(draft?.getAttribute("x")).toBe("100")
    expect(draft?.getAttribute("width")).toBe("100")
    expect(draft?.getAttribute("height")).toBe("50")
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 150 })
    // Committed: the shape moved to the shapes group; overlay has handles
    // (the tool selects its own commit) and NO draft.
    const committed = shapeOf(svgEl, "s1")
    expect(committed).not.toBeNull()
    expect(committed?.getAttribute("width")).toBe("100")
    expect(overlayOf(svgEl).querySelector("[data-id]")).toBeNull()
    expect(facade.store.getSnapshot().selection).toEqual(["s1"])
    expect(overlayOf(svgEl).childElementCount).toBe(11)
  })

  it("Escape cancels the draft — nothing commits", () => {
    const { svgEl } = setup({ tool: RECT_TOOL_ID })
    stubCtm(svgEl, IDENTITY_CTM)
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    fireEvent.keyDown(svgEl, { key: "Escape" })
    expect(overlayOf(svgEl).querySelector("[data-id]")).toBeNull()
    // The follow-up pointerup must not resurrect a commit (draft is null).
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 150 })
    expect(shapesGroup(svgEl).childElementCount).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 3b. Collision-safe id dispenser (S11 — imported/restored documents carry
// their own s1..sN ids (§4.2); a bare counter would re-hand-out "s1" and
// the add-shape reducer rejects duplicates SILENTLY)
// ---------------------------------------------------------------------------

describe("SvgCanvas: collision-safe shape ids (S11)", () => {
  it("drawing over an imported s1 hands out s2, then s3 — never a duplicate", () => {
    // The parser's import always starts at "s1" (§4.2) — the seeded shape
    // below stands in for an imported document.
    const { facade, svgEl } = setup({
      tool: RECT_TOOL_ID,
      shapes: [rectShape({ id: "s1" })],
    })
    stubCtm(svgEl, IDENTITY_CTM)

    firePointer(svgEl, "pointerdown", { clientX: 300, clientY: 300 })
    firePointer(svgEl, "pointermove", { clientX: 400, clientY: 350 })
    firePointer(svgEl, "pointerup", { clientX: 400, clientY: 350 })

    expect(facade.store.getSnapshot().document.shapes).toHaveLength(2)
    // The commit landed as "s2" — visible in the shapes group, not
    // silently dropped by the duplicate-id guard.
    expect(shapeOf(svgEl, "s2")).not.toBeNull()
    expect(shapeOf(svgEl, "s1")).not.toBeNull()
    expect(shapesGroup(svgEl).childElementCount).toBe(2)

    // A second draw skips the now-taken s2 → s3 (the dispenser reads the
    // live document at hand-out time, §3.5 discipline).
    firePointer(svgEl, "pointerdown", { clientX: 500, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 550, clientY: 150 })
    firePointer(svgEl, "pointerup", { clientX: 550, clientY: 150 })
    expect(shapeOf(svgEl, "s3")).not.toBeNull()
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(3)
  })
})

// ---------------------------------------------------------------------------
// 4. Zoom cluster (corner buttons + readout)
// ---------------------------------------------------------------------------

describe("SvgCanvas: zoom cluster", () => {
  it("zoom in steps 1.25× anchored at the viewport center; readout follows", () => {
    const { container, svgEl } = setup()
    expect(readout(container).textContent).toBe("100%")
    act(() => {
      fireEvent.click(buttonOf(container, "Zoom in"))
    })
    // Center (400,300) pinned: pan' = 400 − 400·(1/1.25) = 80 (same for y).
    expect(svgEl.getAttribute("viewBox")).toBe("80 60 640 480")
    expect(readout(container).textContent).toBe("125%")
  })

  it("zoom out steps 0.8× about the same center", () => {
    const { container, svgEl } = setup()
    act(() => {
      fireEvent.click(buttonOf(container, "Zoom out"))
    })
    // pan' = 400 − 400·(1/0.8) = −100; 800/0.8 = 1000; 600/0.8 = 750.
    expect(svgEl.getAttribute("viewBox")).toBe("-100 -75 1000 750")
    expect(readout(container).textContent).toBe("80%")
  })

  it("the readout resets zoom to { 1, 0, 0 }", () => {
    const { container, svgEl } = setup()
    act(() => {
      fireEvent.click(buttonOf(container, "Zoom in"))
      fireEvent.click(buttonOf(container, "Zoom in"))
    })
    expect(readout(container).textContent).toBe("156%")
    act(() => {
      fireEvent.click(readout(container))
    })
    expect(svgEl.getAttribute("viewBox")).toBe("0 0 800 600")
    expect(readout(container).textContent).toBe("100%")
  })
})

// ---------------------------------------------------------------------------
// 3c. Keyboard seam (S11 — §2 #13 bindings through the canvas onKeyDown):
// the chain is TOOL-FIRST (recorded §3.7 wording correction — the select
// tool's Escape gesture-cancel), then ./shortcuts' global handler; the
// handler is pure + unit-tested in shortcuts.test.ts, so the seam tests
// only prove the WIRING (consumed → preventDefault → fireEvent false).
// ---------------------------------------------------------------------------

describe("SvgCanvas: keyboard seam (S11)", () => {
  it("'r' switches the tool and the event is prevented", () => {
    const { facade, svgEl } = setup()
    // fireEvent returns false when preventDefault ran (consumed binding).
    expect(fireEvent.keyDown(svgEl, { key: "r" })).toBe(false)
    expect(facade.store.getSnapshot().activeToolId).toBe(RECT_TOOL_ID)
  })

  it("an unconsumed key keeps its default (fireEvent true)", () => {
    const { svgEl } = setup()
    expect(fireEvent.keyDown(svgEl, { key: "q" })).toBe(true)
  })

  it("Delete removes the selected shape", () => {
    const { facade, svgEl } = setup({ shapes: [rectShape()] })
    act(() => {
      facade.commands.select(["r1"])
    })
    expect(fireEvent.keyDown(svgEl, { key: "Delete" })).toBe(false)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
    expect(shapesGroup(svgEl).childElementCount).toBe(0)
  })

  it("arrows nudge the selection (1 px; Shift 10 px)", () => {
    const { facade, svgEl } = setup({ shapes: [rectShape()] })
    act(() => {
      facade.commands.select(["r1"])
    })
    fireEvent.keyDown(svgEl, { key: "ArrowRight" })
    expect(facade.store.getSnapshot().document.shapes[0]?.transform).toEqual([
      1, 0, 0, 1, 1, 0,
    ])
    fireEvent.keyDown(svgEl, { key: "ArrowDown", shiftKey: true })
    expect(facade.store.getSnapshot().document.shapes[0]?.transform).toEqual([
      1, 0, 0, 1, 1, 10,
    ])
  })

  it("Escape falls through to the global handler when the tool has no draft", () => {
    // Rect tool: its onKeyDown only consumes Escape MID-draft — with a
    // live selection and no draft, the global fallback deselects (§2 #13).
    const { facade, svgEl } = setup({
      tool: RECT_TOOL_ID,
      shapes: [rectShape()],
    })
    act(() => {
      facade.commands.select(["r1"])
    })
    expect(fireEvent.keyDown(svgEl, { key: "Escape" })).toBe(false)
    expect(facade.store.getSnapshot().selection).toEqual([])
  })

  it("the select tool consumes Escape FIRST — the gesture-cancel chain is intact", () => {
    // Same seam, select tool + mid-move gesture: the TOOL's Escape (cancel
    // gesture) must win over any global binding — the recorded reason the
    // chain is tool-first (§3.7 wording correction).
    const { facade, svgEl } = setup({ shapes: [rectShape()] })
    stubCtm(svgEl, IDENTITY_CTM)
    act(() => {
      facade.commands.select(["r1"])
    })
    // Start a move gesture on the shape, then Escape cancels it.
    firePointer(svgEl, "pointerdown", { clientX: 150, clientY: 150 })
    firePointer(svgEl, "pointermove", { clientX: 180, clientY: 150 })
    const moved = facade.store.getSnapshot().document.shapes[0]?.transform
    expect(moved).not.toEqual(IDENTITY_MATRIX)
    expect(fireEvent.keyDown(svgEl, { key: "Escape" })).toBe(false)
    // Cancel = the coalesced transient entry is reverted (one undo step).
    expect(facade.store.getSnapshot().document.shapes[0]?.transform).toEqual(
      IDENTITY_MATRIX
    )
    // The selection SURVIVES the gesture-cancel (deselect is the other
    // Escape branch — the tool handled this one, global never ran).
    expect(facade.store.getSnapshot().selection).toEqual(["r1"])
  })
})

// ---------------------------------------------------------------------------
// 5. The right-click gate (TODO 6.14d — Inkscape's selection rule + the
// "nothing to act on" suppression). The GATE lives here (only this file
// has the CTM seam); the menu UI is proven in CanvasContextMenu.test.tsx.
// NOTE: the fireEvent contract CANNOT distinguish the cases — Radix's own
// trigger handler preventDefaults when the menu OPENS (source-verified),
// exactly like the gate's suppression. The honest observable is the menu's
// PRESENCE: findByRole proves it opened, a post-flush queryByRole proves
// suppression.
// ---------------------------------------------------------------------------

describe("SvgCanvas: context-menu gate (6.14d)", () => {
  it("right-clicking an UNSELECTED shape replaces the selection", async () => {
    const { facade, svgEl } = setup({
      shapes: [rectShape({ id: "r1" }), rectShape({ id: "r2", x: 400 })],
    })
    stubCtm(svgEl, IDENTITY_CTM)
    act(() => {
      facade.commands.select(["r2"])
    })
    // Right-click over r1 (100..200) while r2 is selected → [r1], and the
    // menu opens (the gate did not suppress).
    fireEvent.contextMenu(svgEl, { clientX: 150, clientY: 150 })
    await screen.findByRole("menu")
    expect(facade.store.getSnapshot().selection).toEqual(["r1"])
  })

  it("right-clicking a SELECTED shape keeps the whole selection", async () => {
    const { facade, svgEl } = setup({
      shapes: [rectShape({ id: "r1" }), rectShape({ id: "r2", x: 400 })],
    })
    stubCtm(svgEl, IDENTITY_CTM)
    act(() => {
      facade.commands.select(["r1", "r2"])
    })
    fireEvent.contextMenu(svgEl, { clientX: 150, clientY: 150 })
    await screen.findByRole("menu")
    expect(facade.store.getSnapshot().selection).toEqual(["r1", "r2"])
  })

  it("a miss keeps the selection — the menu still opens", async () => {
    const { facade, svgEl } = setup({ shapes: [rectShape()] })
    stubCtm(svgEl, IDENTITY_CTM)
    act(() => {
      facade.commands.select(["r1"])
    })
    // Empty canvas (700,500 is outside the 100..200 rect): the menu acts
    // on the live selection, so it opens.
    fireEvent.contextMenu(svgEl, { clientX: 700, clientY: 500 })
    await screen.findByRole("menu")
    expect(facade.store.getSnapshot().selection).toEqual(["r1"])
  })

  it("no hit + no selection → the menu is SUPPRESSED", async () => {
    const { svgEl } = setup()
    stubCtm(svgEl, IDENTITY_CTM)
    // Nothing to act on: the gate preventDefaults — Radix's composeEvent-
    // Handlers skips the trigger's open (source-verified) and the browser
    // menu never appears. Proof: no menu ever mounts.
    fireEvent.contextMenu(svgEl, { clientX: 700, clientY: 500 })
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.queryByRole("menu")).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// PC28 — per-document centering (the Open/New papercut).
// ---------------------------------------------------------------------------

/**
 * Stub the pane measurement: the component's ResizeObserver fires
 * SYNCHRONOUSLY on observe, so setup() returns with a measured pane.
 */
function stubMeasuredPane(width: number, height: number): void {
  class StubResizeObserver {
    #callback: (entries: unknown[]) => void
    constructor(callback: (entries: unknown[]) => void) {
      this.#callback = callback
    }
    observe(): void {
      this.#callback([
        { contentRect: { width, height } } as unknown as ResizeObserverEntry,
      ])
    }
    unobserve(): void {}
    disconnect(): void {}
  }
  vi.stubGlobal("ResizeObserver", StubResizeObserver)
}

describe("SvgCanvas: per-document centering (PC28)", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("centers after open/New (reset parks the view at the origin default) and never on canvas resize", () => {
    stubMeasuredPane(1000, 800)
    const { facade } = setup()
    const view = () => facade.store.getSnapshot().view

    // Fresh mount: the default 800x600 page is centered in the pane.
    expect([view().panX, view().panY]).toEqual(
      centeredPan({ width: 800, height: 600 }, 1, { width: 1000, height: 800 })
    )

    // A reset (Open / New / draft restore) parks the view at the origin
    // default — pre-fix that left the page corner-parked under the 6.14a
    // full-bleed viewport; now it re-centers per document.
    act(() => {
      facade.commands.reset({ canvas: { width: 200, height: 100 }, shapes: [] })
    })
    expect([view().panX, view().panY]).toEqual(
      centeredPan({ width: 200, height: 100 }, 1, { width: 1000, height: 800 })
    )

    // A canvas resize MUTATES the document (same reference): the user's
    // view stands — no re-center, no jump.
    const before = [view().panX, view().panY]
    act(() => {
      facade.commands.dispatch({ type: "set-canvas-size", width: 1280, height: 720 })
    })
    expect([view().panX, view().panY]).toEqual(before)
  })
})
