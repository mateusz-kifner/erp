// @vitest-environment jsdom
// PropertiesPanel tests (step 6.8, stage S8 — the §7-S8 proof at component
// level): the panel renders from the selection slice; fill/stroke edits
// (hex + None + the ColorArea/AlphaSlider picker parts) and the stroke width
// commit through the command bus with the plan's undo semantics (one entry
// per commit; transient coalescing = one entry per picker drag); §2.1.6
// opacity (percent input + AlphaSlider, hex NEVER carries alpha) and §2.1.7
// numeric geometry fields (Enter/blur commit, Escape/invalid revert,
// clamps, per-kind mapping) commit through `update-shape-geometry`;
// multi-selection shows the §2.1.3 count readout, applies style edits to ALL
// selected shapes, and hides the geometry fields.
//
// TODO 6.14c: the panel is a GROUPED section stack ("Fill & stroke" paint /
// "Geometry" / "Transform") and NOTHING-selected delegates to the canvas
// settings (CanvasSizeControls, reused as-is) — the grouping/applicability
// tests below pin the observable contract: which controls exist per selection
// state and per shape kind.
//
// Recipes per the S7 handoff: ONE act() per fireEvent in a sequence; the
// picker drags drive mantine useMove with a stubbed getBoundingClientRect
// (jsdom has no layout — the kit guards on rect.width/height) and wait for
// its requestAnimationFrame callback.
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import tinycolor2 from "tinycolor2"

import {
  createDefaultStyle,
  createEditorStore,
  IDENTITY_MATRIX,
  rotationAround,
  serializeDocument,
  type EllipseShape,
  type EditorStoreFacade,
  type LineShape,
  type Matrix6,
  type PolylineShape,
  type RectShape,
  type Shape,
} from "../index"

import colors from "@/components/ui/ColorPicker/colors.json"

import { PropertiesPanel } from "./PropertiesPanel"

afterEach(() => {
  cleanup()
})

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function rectShape(overrides: Partial<RectShape> = {}): RectShape {
  return {
    id: "s1",
    kind: "rect",
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  }
}

function ellipseShape(overrides: Partial<EllipseShape> = {}): EllipseShape {
  return {
    id: "s1",
    kind: "ellipse",
    cx: 30,
    cy: 40,
    rx: 25,
    ry: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  }
}

function lineShape(overrides: Partial<LineShape> = {}): LineShape {
  return {
    id: "s1",
    kind: "line",
    x1: 5,
    y1: 15,
    x2: 95,
    y2: 105,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  }
}

function polylineShape(overrides: Partial<PolylineShape> = {}): PolylineShape {
  return {
    id: "s1",
    kind: "polyline",
    points: [
      [0, 0],
      [100, 0],
      [50, 80],
    ],
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  }
}

function setup(facade: EditorStoreFacade = createEditorStore()) {
  const utils = render(<PropertiesPanel facade={facade} />)
  return { facade, utils }
}

function addAndSelect(facade: EditorStoreFacade, ...shapes: Shape[]): void {
  act(() => {
    for (const shape of shapes) {
      facade.commands.dispatch({ type: "add-shape", shape })
    }
    facade.commands.select(shapes.map((s) => s.id))
  })
}

const shapeAt = (facade: EditorStoreFacade, index = 0): Shape | undefined =>
  facade.store.getSnapshot().document.shapes[index]

/** Narrowed rect accessor (the geometry tests read x/y/width/height — the
 *  union has no such common keys). */
const rectAt = (
  facade: EditorStoreFacade,
  index = 0
): RectShape | undefined => {
  const s = facade.store.getSnapshot().document.shapes[index]
  return s?.kind === "rect" ? s : undefined
}

const fillOf = (facade: EditorStoreFacade, index = 0): string | null =>
  facade.store.getSnapshot().document.shapes[index]?.style.fill ?? null

const strokeOf = (facade: EditorStoreFacade, index = 0): string | null =>
  facade.store.getSnapshot().document.shapes[index]?.style.stroke ?? null

const widthOf = (facade: EditorStoreFacade, index = 0): number =>
  facade.store.getSnapshot().document.shapes[index]?.style.strokeWidth ?? -1

const fillOpacityOf = (facade: EditorStoreFacade, index = 0): number =>
  facade.store.getSnapshot().document.shapes[index]?.style.fillOpacity ?? -1

function input(
  utils: ReturnType<typeof setup>["utils"],
  id: string
): HTMLInputElement {
  const el = utils.container.querySelector<HTMLInputElement>(`#${id}`)
  if (el === null) throw new Error(`input #${id} not rendered`)
  return el
}

/** Stub a kit color part's getBoundingClientRect (jsdom has no layout —
 *  mantine useMove guards on rect.width/height): the AlphaSlider root is
 *  360×28, the ColorArea root 200×200. */
function stubKitRect(el: Element, width: number, height: number): void {
  el.getBoundingClientRect = (() => ({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON: () => ({}),
  })) as typeof el.getBoundingClientRect
}

/** Open the fill swatch popover (Radix trigger toggles on click) and return
 *  the rendered dialog. */
function openFillPicker(utils: ReturnType<typeof setup>["utils"]): Element {
  const trigger = utils.container.querySelector<HTMLButtonElement>(
    '[aria-label="Fill color"]'
  )
  if (trigger === null) throw new Error("fill trigger not rendered")
  act(() => {
    fireEvent.click(trigger)
  })
  const dialog = document.querySelector('[role="dialog"]')
  if (dialog === null) throw new Error("popover not rendered")
  return dialog
}

// ---------------------------------------------------------------------------
// Selection-aware rendering
// ---------------------------------------------------------------------------

describe("PropertiesPanel: selection awareness", () => {
  it("no selection → the canvas settings section (6.14c delegation), no style controls", () => {
    const { utils } = setup()
    // The delegated S5 section renders with its own controls…
    expect(utils.container.querySelector("#svg-editor-canvas-width")).not.toBeNull()
    // The background TYPE selector is the always-present control (TODO 6.14f —
    // the per-type hex/swatch controls only render for the document's kind).
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-type")
    ).not.toBeNull()
    expect(
      utils.container.querySelector("#svg-editor-canvas-checkerboard")
    ).not.toBeNull()
    // …and NO shape controls (the "No selection" hint is gone — 6.14c).
    expect(utils.container.querySelector("#svg-editor-fill-hex")).toBeNull()
    expect(utils.container.querySelector("#svg-editor-stroke-width")).toBeNull()
    expect(
      utils.container.querySelector('section[aria-label="Properties"]')
    ).toBeNull()
    expect(utils.container.textContent).not.toContain("No selection")
  })

  it("no selection → the delegated canvas control drives the REAL document (not a stub)", () => {
    const { facade, utils } = setup()
    const width = input(utils, "svg-editor-canvas-width")
    act(() => {
      fireEvent.change(width, { target: { value: "1024" } })
      fireEvent.keyDown(width, { key: "Enter" })
    })
    expect(facade.store.getSnapshot().document.canvas.width).toBe(1024)
  })

  it("single selection → the controls reflect the shape's style", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    expect(input(utils, "svg-editor-fill-hex").value).toBe("#000000")
    expect(input(utils, "svg-editor-stroke-hex").value).toBe("")
    expect(input(utils, "svg-editor-stroke-width").value).toBe("1")
    expect(utils.container.textContent).not.toContain("shapes selected")
  })

  it("reflects external store changes (undo via the bus updates the fields)", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const hex = input(utils, "svg-editor-fill-hex")
    act(() => {
      fireEvent.change(hex, { target: { value: "#ff0000" } })
      fireEvent.keyDown(hex, { key: "Enter" })
    })
    expect(hex.value).toBe("#ff0000")
    act(() => {
      facade.commands.undo()
    })
    expect(hex.value).toBe("#000000")
    act(() => {
      facade.commands.select([])
    })
    // 6.14c: deselecting swaps the panel back to the canvas settings.
    expect(
      utils.container.querySelector("#svg-editor-canvas-width")
    ).not.toBeNull()
    expect(utils.container.querySelector("#svg-editor-fill-hex")).toBeNull()
  })

  it("multi-selection → count readout + edits apply to ALL selected (display = first)", () => {
    const { facade, utils } = setup()
    addAndSelect(
      facade,
      rectShape({ id: "s1" }),
      rectShape({
        id: "s2",
        style: { ...createDefaultStyle(), fill: "#123456" },
      })
    )
    expect(utils.container.textContent).toContain("2 shapes selected")
    // Display comes from the FIRST selected shape.
    expect(input(utils, "svg-editor-fill-hex").value).toBe("#000000")

    act(() => {
      fireEvent.change(input(utils, "svg-editor-fill-hex"), {
        target: { value: "#ff0000" },
      })
      fireEvent.keyDown(input(utils, "svg-editor-fill-hex"), {
        key: "Enter",
      })
    })
    // set-style took BOTH ids — one undo entry.
    expect(fillOf(facade, 0)).toBe("#ff0000")
    expect(fillOf(facade, 1)).toBe("#ff0000")
    act(() => {
      facade.commands.undo()
    })
    expect(fillOf(facade, 0)).toBe("#000000")
    expect(fillOf(facade, 1)).toBe("#123456")
  })
})

// ---------------------------------------------------------------------------
// TODO 6.14c — grouped sections + per-kind applicability
// ---------------------------------------------------------------------------

describe("PropertiesPanel: grouped sections (TODO 6.14c)", () => {
  /** The group container carrying the heading text (null = not rendered).
   *  Groups are heading + stacked fields (PanelGroup); the heading span is
   *  the group's only handle a user sees. */
  function groupOf(
    utils: ReturnType<typeof setup>["utils"],
    label: string
  ): HTMLElement | null {
    const heading = [...utils.container.querySelectorAll("span")].find(
      (el) => el.textContent === label
    )
    return heading?.parentElement ?? null
  }

  it("single selection → paint + geometry + transform groups with their controls", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())

    const paint = groupOf(utils, "Fill & stroke")
    expect(paint?.querySelector("#svg-editor-fill-hex")).not.toBeNull()
    expect(paint?.querySelector("#svg-editor-stroke-hex")).not.toBeNull()
    expect(paint?.querySelector("#svg-editor-stroke-width")).not.toBeNull()

    const geometry = groupOf(utils, "Geometry")
    expect(geometry?.querySelector("#svg-editor-geo-x")).not.toBeNull()
    expect(geometry?.querySelector("#svg-editor-geo-w")).not.toBeNull()

    const transform = groupOf(utils, "Transform")
    expect(
      transform?.querySelector('button[aria-label="Reset rotation"]')
    ).not.toBeNull()
  })

  it("line: the geometry group carries the endpoint fields, not the box fields", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, lineShape())
    const geometry = groupOf(utils, "Geometry")
    expect(geometry?.querySelector("#svg-editor-geo-x2")).not.toBeNull()
    expect(geometry?.querySelector("#svg-editor-geo-x")).toBeNull()
    // Paint + transform stay (universal properties — every kind has them).
    expect(groupOf(utils, "Fill & stroke")).not.toBeNull()
    expect(groupOf(utils, "Transform")).not.toBeNull()
  })

  it("polyline: the geometry group is the bbox readout — no inputs", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, polylineShape()) // box 0,0 → 100×80
    const geometry = groupOf(utils, "Geometry")
    expect(geometry?.textContent).toContain("Bounding box")
    expect(geometry?.querySelector("input[type='number']")).toBeNull()
  })

  it("multi-selection → the applicable common subset: paint group + count readout", () => {
    const { facade, utils } = setup()
    // A MIXED set (rect + line): no common geometry field set exists, so
    // only the universal paint group renders (recorded 6.14c judgment).
    addAndSelect(facade, rectShape({ id: "s1" }), lineShape({ id: "s2" }))
    expect(utils.container.textContent).toContain("2 shapes selected")
    expect(groupOf(utils, "Fill & stroke")).not.toBeNull()
    expect(groupOf(utils, "Geometry")).toBeNull()
    expect(groupOf(utils, "Transform")).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Fill / stroke: hex input, None, picker
// ---------------------------------------------------------------------------

describe("PropertiesPanel: fill/stroke fields", () => {
  it("hex Enter commits (normalized through tinycolor2); undo restores — one entry", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const hex = input(utils, "svg-editor-fill-hex")
    act(() => {
      fireEvent.change(hex, { target: { value: "#FF0000" } })
      fireEvent.keyDown(hex, { key: "Enter" })
    })
    expect(fillOf(facade)).toBe("#ff0000") // normalized
    expect(facade.store.getSnapshot().canUndo).toBe(true)
    act(() => {
      facade.commands.undo()
    })
    // ONE undo entry fully restored the previous value — a per-keystroke
    // dispatch would have left "#ff000" behind after a single undo.
    expect(fillOf(facade)).toBe("#000000")
    expect(hex.value).toBe("#000000")
  })

  it("hex blur commits", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const hex = input(utils, "svg-editor-stroke-hex")
    act(() => {
      fireEvent.change(hex, { target: { value: "rgb(0, 128, 255)" } })
      fireEvent.blur(hex)
    })
    expect(strokeOf(facade)).toBe("#0080ff")
  })

  it("hex Escape reverts the draft to the committed value", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const hex = input(utils, "svg-editor-fill-hex")
    // One act() per event (the S7 recipe): the Escape's clear must FLUSH
    // before the blur dispatches, or the blur handler commits the stale draft.
    act(() => {
      fireEvent.change(hex, { target: { value: "#abcdef" } })
    })
    act(() => {
      fireEvent.keyDown(hex, { key: "Escape" })
    })
    act(() => {
      fireEvent.blur(hex)
    })
    expect(fillOf(facade)).toBe("#000000")
    expect(hex.value).toBe("#000000")
  })

  it("empty/invalid hex reverts silently", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const hex = input(utils, "svg-editor-fill-hex")
    act(() => {
      fireEvent.change(hex, { target: { value: "not-a-color" } })
      fireEvent.blur(hex)
    })
    expect(fillOf(facade)).toBe("#000000")
    expect(hex.value).toBe("#000000")
    act(() => {
      fireEvent.change(hex, { target: { value: "" } })
      fireEvent.blur(hex)
    })
    expect(fillOf(facade)).toBe("#000000")
    expect(hex.value).toBe("#000000")
  })

  it("the None button sets the paint to null; undo restores", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const noneBtn = utils.container.querySelector<HTMLButtonElement>(
      '[aria-label="Set fill to none"]'
    )
    if (noneBtn === null) throw new Error("none button not rendered")
    act(() => {
      noneBtn.click()
    })
    expect(fillOf(facade)).toBeNull()
    expect(input(utils, "svg-editor-fill-hex").value).toBe("")
    act(() => {
      facade.commands.undo()
    })
    expect(fillOf(facade)).toBe("#000000")
  })

  it("a ColorArea drag commits hex live (transient) — ONE undo entry per drag", async () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())

    // Open the fill popover (Radix trigger toggles on click).
    const trigger = utils.container.querySelector<HTMLButtonElement>(
      '[aria-label="Fill color"]'
    )
    if (trigger === null) throw new Error("fill trigger not rendered")
    act(() => {
      fireEvent.click(trigger)
    })

    // The kit's ColorArea root (200×200 inline styles) — jsdom has no
    // layout, and mantine useMove guards on rect.width/height, so the test
    // stubs the rect (the SvgEditorPage.test getScreenCTM precedent).
    const dialog = document.querySelector('[role="dialog"]')
    if (dialog === null) throw new Error("popover not rendered")
    const area = [...dialog.querySelectorAll("div")].find(
      (el) => el.style.width === "200px" && el.style.height === "200px"
    )
    if (area === undefined) throw new Error("ColorArea not rendered")
    area.getBoundingClientRect = (() => ({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 200,
      bottom: 200,
      width: 200,
      height: 200,
      toJSON: () => ({}),
    })) as typeof area.getBoundingClientRect

    // Drag to (100, 100) → s=0.5, v=0.5 over the committed hue.
    const expected = tinycolor2
      .fromRatio({ h: 0, s: 0.5, v: 0.5, a: 1 })
      .toHexString()
    await act(async () => {
      area.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          clientX: 100,
          clientY: 100,
        })
      )
      document.dispatchEvent(
        new MouseEvent("mousemove", { clientX: 100, clientY: 100 })
      )
      // mantine scrubs through requestAnimationFrame — let it run.
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    // LIVE preview: the transient dispatch already committed mid-drag.
    expect(fillOf(facade)).toBe(expected)

    // Release: stopScrubbing → onActive(false) → endGesture (+ rAF net).
    await act(async () => {
      document.dispatchEvent(new MouseEvent("mouseup"))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })

    // ONE undo entry for the whole drag (the bus's transient coalescing).
    act(() => {
      facade.commands.undo()
    })
    expect(fillOf(facade)).toBe("#000000")
  })
})

// ---------------------------------------------------------------------------
// Color picker popover — TODO 6.13 (capability parity) + 6.14e (hue slider)
// ---------------------------------------------------------------------------

/** Find the HueSlider ROOT inside the dialog (useMove's ref element: the
 *  360px-wide column — its track child carries the rainbow gradient; the
 *  AlphaSlider root is also 360px wide but has an explicit 28px height). */
function hueTrackOf(dialog: Element): HTMLElement {
  const root = [...dialog.querySelectorAll("div")].find(
    (el) => el.style.width === "360px" && el.style.height === ""
  ) as HTMLElement | undefined
  if (root === undefined) throw new Error("HueSlider not rendered")
  return root
}

/** Find the ColorArea root (200×200 inline styles) inside the dialog. */
function colorAreaOf(dialog: Element): HTMLElement {
  const area = [...dialog.querySelectorAll("div")].find(
    (el) => el.style.width === "200px" && el.style.height === "200px"
  ) as HTMLElement | undefined
  if (area === undefined) throw new Error("ColorArea not rendered")
  return area
}

/** Scrub an element with mantine useMove geometry (stubbed rect + rAF wait). */
async function scrub(
  el: HTMLElement,
  width: number,
  height: number,
  clientX: number,
  clientY: number
): Promise<void> {
  stubKitRect(el, width, height)
  await act(async () => {
    el.dispatchEvent(
      new MouseEvent("mousedown", {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
      })
    )
    document.dispatchEvent(new MouseEvent("mousemove", { clientX, clientY }))
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
}

async function releaseScrub(): Promise<void> {
  await act(async () => {
    document.dispatchEvent(new MouseEvent("mouseup"))
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
}

describe("PropertiesPanel: color picker popover (6.13/6.14e)", () => {
  it("6.14e: a hue drag on a BLACK fill moves the thumb and dispatches nothing", async () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape()) // default fill #000000 — the case that was dead
    const dialog = openFillPicker(utils)

    // The live preview strip shows the committed hex (6.13 parity).
    expect(dialog.textContent).toContain("#000000")

    // Drag the hue track to its middle → h = 0.5.
    const track = hueTrackOf(dialog)
    await scrub(track, 360, 28, 180, 14)

    // THE 6.14e REGRESSION: the thumb FOLLOWED the pointer. It used to snap
    // back to 0px because the picker state was re-derived from the committed
    // hex — and hex carries no hue at s=0 (black), so h collapsed to 0.
    // Thumb = root > track > thumb circle.
    const thumb = (track.firstElementChild as HTMLElement)
      .firstElementChild as HTMLElement
    expect(Number.parseFloat(thumb.style.left)).toBeCloseTo(180, 0)

    // Honest live preview: the fill IS still black — a hue-only scrub on an
    // achromatic color changes no pixel.
    expect(fillOf(facade)).toBe("#000000")

    await releaseScrub()

    // And it spewed NO empty undo entries: `select` is not undoable, so the
    // stack holds exactly the add-shape — one undo removes the shape. (An
    // achromatic hue scrub that dispatched would surface as a second,
    // no-op undo step here.)
    act(() => {
      facade.commands.undo()
    })
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
  })

  it("6.14e: the hue picked on an achromatic fill survives to the next chromatic pick", async () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const dialog = openFillPicker(utils)

    // Hue to the middle while the fill is black (h lives ONLY in the picker).
    await scrub(hueTrackOf(dialog), 360, 28, 180, 14)
    await releaseScrub()

    // Raise saturation/value in the ColorArea → the committed fill carries
    // the hue picked BEFORE the color became visible (standard HSV
    // semantics — the legacy kit picker's behavior).
    await scrub(colorAreaOf(dialog), 200, 200, 100, 100) // s=0.5, v=0.5
    expect(fillOf(facade)).toBe(
      tinycolor2.fromRatio({ h: 0.5, s: 0.5, v: 0.5, a: 1 }).toHexString()
    )
    await releaseScrub()

    // ONE undo entry for the whole gesture.
    act(() => {
      facade.commands.undo()
    })
    expect(fillOf(facade)).toBe("#000000")
  })

  it("6.14e: a hue drag on a chromatic fill commits live — ONE undo entry", async () => {
    const { facade, utils } = setup()
    addAndSelect(
      facade,
      rectShape({ style: { ...createDefaultStyle(), fill: "#ff0000" } })
    )
    const dialog = openFillPicker(utils)

    await scrub(hueTrackOf(dialog), 360, 28, 180, 14) // h = 0.5
    expect(fillOf(facade)).toBe(
      tinycolor2.fromRatio({ h: 0.5, s: 1, v: 1, a: 1 }).toHexString()
    )

    await releaseScrub()
    act(() => {
      facade.commands.undo()
    })
    expect(fillOf(facade)).toBe("#ff0000")
  })

  it("6.13: a palette swatch click commits the fill — ONE undo entry", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const dialog = openFillPicker(utils)

    const paletteBtn = [...dialog.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Palette")
    )
    if (paletteBtn === undefined) throw new Error("palette toggle not rendered")
    act(() => {
      paletteBtn.click()
    })

    const firstGroup = Object.values(colors["JHK Basic"] as Record<string, string>)[0]
    const swatch = [...dialog.querySelectorAll("div")].find(
      (el) => el.className === "h-6 w-6 rounded" && el.style.background !== ""
    )
    if (swatch === undefined) throw new Error("palette swatch not rendered")
    act(() => {
      swatch.click()
    })

    expect(fillOf(facade)).toBe(tinycolor2(firstGroup).toHexString())
    act(() => {
      facade.commands.undo()
    })
    expect(fillOf(facade)).toBe("#000000")
  })

  it("6.13: the popover exposes the eyedropper and preview controls", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const dialog = openFillPicker(utils)
    const eyedropper = dialog.querySelector('[aria-label="Pick color from screen"]')
    expect(eyedropper).not.toBeNull()
    // jsdom has no EyeDropper API → the button renders disabled there.
    expect(eyedropper?.hasAttribute("disabled")).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Stroke width: numeric input + slider
// ---------------------------------------------------------------------------

describe("PropertiesPanel: stroke width", () => {
  it("numeric Enter commits; out-of-range clamps to the slider range 0–24", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const num = input(utils, "svg-editor-stroke-width")
    act(() => {
      fireEvent.change(num, { target: { value: "5" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(widthOf(facade)).toBe(5)
    act(() => {
      fireEvent.change(num, { target: { value: "99" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(widthOf(facade)).toBe(24)
    act(() => {
      fireEvent.change(num, { target: { value: "-3" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(widthOf(facade)).toBe(0)
  })

  it("slider keyboard (ArrowRight) increments with ONE undo entry", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const thumb = utils.container.querySelector<HTMLElement>('[role="slider"]')
    if (thumb === null) throw new Error("slider thumb not rendered")
    act(() => {
      thumb.focus()
    })
    act(() => {
      fireEvent.keyDown(thumb, { key: "ArrowRight" })
      fireEvent.keyUp(thumb, { key: "ArrowRight" })
    })
    expect(widthOf(facade)).toBe(2)
    act(() => {
      facade.commands.undo()
    })
    // One entry — the drag-transient coalescing closed by the keyup closer.
    expect(widthOf(facade)).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// §2.1.6 — fill/stroke opacity: percent input + AlphaSlider
// ---------------------------------------------------------------------------

describe("PropertiesPanel: fill/stroke opacity (§2.1.6)", () => {
  it("percent Enter commits the 0–1 ratio; the aria-label carries the value; undo restores", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const num = input(utils, "svg-editor-fill-opacity")
    expect(num.getAttribute("aria-label")).toBe("Fill opacity 100%")
    act(() => {
      fireEvent.change(num, { target: { value: "50" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(fillOpacityOf(facade)).toBe(0.5)
    // The aria-label tracks the committed value (§2.1.6 string requirement).
    expect(
      input(utils, "svg-editor-fill-opacity").getAttribute("aria-label")
    ).toBe("Fill opacity 50%")
    act(() => {
      facade.commands.undo()
    })
    expect(fillOpacityOf(facade)).toBe(1)
  })

  it("stroke opacity commits through its own Style field", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const num = input(utils, "svg-editor-stroke-opacity")
    expect(num.getAttribute("aria-label")).toBe("Stroke opacity 100%")
    act(() => {
      fireEvent.change(num, { target: { value: "25" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(
      facade.store.getSnapshot().document.shapes[0]?.style.strokeOpacity
    ).toBe(0.25)
    expect(fillOpacityOf(facade)).toBe(1) // the fill field untouched
  })

  it("percent clamps to 0–100 and rounds to an integer", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const num = input(utils, "svg-editor-fill-opacity")
    act(() => {
      fireEvent.change(num, { target: { value: "150" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(fillOpacityOf(facade)).toBe(1)
    act(() => {
      fireEvent.change(num, { target: { value: "-20" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(fillOpacityOf(facade)).toBe(0)
    act(() => {
      fireEvent.change(num, { target: { value: "33.7" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(fillOpacityOf(facade)).toBe(0.34) // integer percent, step-5 row
  })

  it("percent Escape/invalid reverts silently", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const num = input(utils, "svg-editor-fill-opacity")
    act(() => {
      fireEvent.change(num, { target: { value: "40" } })
    })
    act(() => {
      fireEvent.keyDown(num, { key: "Escape" })
    })
    act(() => {
      fireEvent.blur(num)
    })
    expect(fillOpacityOf(facade)).toBe(1)
    expect(num.value).toBe("100")
    // Empty (type=number sanitizes junk to "") → revert, no dispatch.
    act(() => {
      fireEvent.change(num, { target: { value: "" } })
      fireEvent.blur(num)
    })
    expect(fillOpacityOf(facade)).toBe(1)
    expect(num.value).toBe("100")
  })

  it("AlphaSlider drag moves fillOpacity — hex UNCHANGED; ONE undo entry", async () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const dialog = openFillPicker(utils)
    // The AlphaSlider root is the 360×28 checkerboard div (HueSlider's root
    // has no explicit height — the size pair disambiguates).
    const slider = [...dialog.querySelectorAll("div")].find(
      (el) => el.style.width === "360px" && el.style.height === "28px"
    )
    if (slider === undefined) throw new Error("AlphaSlider not rendered")
    stubKitRect(slider, 360, 28)

    // Drag to x=180 over 360px → a = 0.5 (mantine scrubs via rAF).
    await act(async () => {
      slider.dispatchEvent(
        new MouseEvent("mousedown", {
          bubbles: true,
          cancelable: true,
          clientX: 180,
          clientY: 14,
        })
      )
      document.dispatchEvent(
        new MouseEvent("mousemove", { clientX: 180, clientY: 14 })
      )
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    expect(fillOpacityOf(facade)).toBeCloseTo(0.5, 5)
    // The §2.1.6 adjudication: alpha NEVER bakes into the hex.
    expect(fillOf(facade)).toBe("#000000")

    await act(async () => {
      document.dispatchEvent(new MouseEvent("mouseup"))
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    act(() => {
      facade.commands.undo()
    })
    // ONE undo entry for the whole drag (the bus's transient coalescing).
    expect(fillOpacityOf(facade)).toBe(1)
    expect(fillOf(facade)).toBe("#000000")
  })

  it("serializeDocument emits fill-opacity after a panel edit (omitted at 1)", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    expect(
      serializeDocument(facade.store.getSnapshot().document)
    ).not.toContain("fill-opacity")
    const num = input(utils, "svg-editor-fill-opacity")
    act(() => {
      fireEvent.change(num, { target: { value: "50" } })
      fireEvent.keyDown(num, { key: "Enter" })
    })
    expect(serializeDocument(facade.store.getSnapshot().document)).toContain(
      'fill-opacity="0.5"'
    )
  })
})

// ---------------------------------------------------------------------------
// §2.1.7 — numeric geometry fields
// ---------------------------------------------------------------------------

describe("PropertiesPanel: numeric geometry fields (§2.1.7)", () => {
  it("rect: Enter commits through update-shape-geometry — NOT per keystroke; ONE undo entry", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const x = input(utils, "svg-editor-geo-x")
    expect(x.value).toBe("10")
    act(() => {
      fireEvent.change(x, { target: { value: "42" } })
    })
    // Draft discipline: typing alone dispatches NOTHING (undo stack clean).
    expect(rectAt(facade)?.x).toBe(10)
    act(() => {
      fireEvent.keyDown(x, { key: "Enter" })
    })
    expect(rectAt(facade)?.x).toBe(42)
    act(() => {
      facade.commands.undo()
    })
    // One entry fully restored the commit.
    expect(rectAt(facade)?.x).toBe(10)
    expect(input(utils, "svg-editor-geo-x").value).toBe("10")
  })

  it("rect: blur commits; Escape reverts; invalid/empty reverts silently", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const w = input(utils, "svg-editor-geo-w")
    act(() => {
      fireEvent.change(w, { target: { value: "120" } })
      fireEvent.blur(w)
    })
    expect(rectAt(facade)?.width).toBe(120)
    const h = input(utils, "svg-editor-geo-h")
    act(() => {
      fireEvent.change(h, { target: { value: "999" } })
    })
    act(() => {
      fireEvent.keyDown(h, { key: "Escape" })
    })
    act(() => {
      fireEvent.blur(h)
    })
    expect(rectAt(facade)?.height).toBe(50)
    expect(h.value).toBe("50")
    act(() => {
      fireEvent.change(h, { target: { value: "" } })
      fireEvent.blur(h)
    })
    expect(rectAt(facade)?.height).toBe(50)
    expect(h.value).toBe("50")
  })

  it("clamps: coordinates ±100000, sizes ≥ 0", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    const x = input(utils, "svg-editor-geo-x")
    act(() => {
      fireEvent.change(x, { target: { value: "999999" } })
      fireEvent.keyDown(x, { key: "Enter" })
    })
    expect(rectAt(facade)?.x).toBe(100000)
    act(() => {
      fireEvent.change(x, { target: { value: "-999999" } })
      fireEvent.keyDown(x, { key: "Enter" })
    })
    expect(rectAt(facade)?.x).toBe(-100000)
    const w = input(utils, "svg-editor-geo-w")
    act(() => {
      fireEvent.change(w, { target: { value: "-5" } })
      fireEvent.keyDown(w, { key: "Enter" })
    })
    expect(rectAt(facade)?.width).toBe(0)
  })

  it("ellipse: W/H display DIAMETERS; commits map to rx/ry (÷2)", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, ellipseShape()) // rx 25, ry 10
    expect(input(utils, "svg-editor-geo-w").value).toBe("50")
    expect(input(utils, "svg-editor-geo-h").value).toBe("20")
    expect(input(utils, "svg-editor-geo-x").value).toBe("30") // cx
    const w = input(utils, "svg-editor-geo-w")
    act(() => {
      fireEvent.change(w, { target: { value: "80" } })
      fireEvent.keyDown(w, { key: "Enter" })
    })
    const shape = shapeAt(facade)
    expect(shape?.kind === "ellipse" && shape.rx).toBe(40)
    act(() => {
      facade.commands.undo()
    })
    expect(input(utils, "svg-editor-geo-w").value).toBe("50")
  })

  it("line: X1/Y1/X2/Y2 fields commit (single grid, no group labels)", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, lineShape())
    expect(utils.container.textContent).not.toContain("Position")
    const x2 = input(utils, "svg-editor-geo-x2")
    act(() => {
      fireEvent.change(x2, { target: { value: "200" } })
      fireEvent.keyDown(x2, { key: "Enter" })
    })
    const shape = shapeAt(facade)
    expect(shape?.kind === "line" && shape.x2).toBe(200)
  })

  it("path/polyline/polygon: bbox readout only — no inputs", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, polylineShape()) // box 0,0 → 100×80
    expect(utils.container.textContent).toContain("Bounding box")
    expect(utils.container.textContent).toContain("W 100")
    expect(utils.container.querySelector("#svg-editor-geo-x")).toBeNull()
    expect(utils.container.querySelector("#svg-editor-geo-w")).toBeNull()
  })

  it("multi-selection hides the geometry fields (readout instead)", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape({ id: "s1" }), rectShape({ id: "s2" }))
    expect(utils.container.textContent).toContain("2 shapes selected")
    expect(utils.container.querySelector("#svg-editor-geo-x")).toBeNull()
    // Style controls remain (apply-to-all) — only geometry hides.
    expect(utils.container.querySelector("#svg-editor-fill-hex")).not.toBeNull()
  })
})

// ---------------------------------------------------------------------------
// Rotation row (TODO 6.14b)
// ---------------------------------------------------------------------------

describe("PropertiesPanel: rotation row (TODO 6.14b)", () => {
  /** The readout = the span right before the reset button (the row's only
   *  two content nodes) — pinned next to the button, not by global text. */
  const rotationReadout = (
    utils: ReturnType<typeof setup>["utils"]
  ): string | null => {
    const button = utils.container.querySelector(
      'button[aria-label="Reset rotation"]'
    )
    return button?.previousElementSibling?.textContent ?? null
  }

  const angleDeg = (m: Matrix6): number =>
    (Math.atan2(m[1], m[0]) * 180) / Math.PI

  it("single selection: live readout; Reset zeroes the rotation, undoably", () => {
    const { facade, utils } = setup()
    // rect 10,20 → 110,70; center (60, 45); rotate 90° about its center.
    addAndSelect(facade, rectShape({ transform: rotationAround(60, 45, 90) }))
    expect(rotationReadout(utils)).toBe("90°")

    act(() => {
      const button = utils.container.querySelector(
        'button[aria-label="Reset rotation"]'
      )
      if (button === null) throw new Error("reset button missing")
      fireEvent.click(button)
    })
    // The readout tracks the committed matrix…
    expect(rotationReadout(utils)).toBe("0°")
    expect(angleDeg(shapeAt(facade)?.transform ?? IDENTITY_MATRIX)).toBeCloseTo(
      0,
      9
    )
    // …the reset cost ONE undo entry…
    expect(facade.store.getSnapshot().canUndo).toBe(true)
    // …and undo restores the rotation (readout included).
    act(() => {
      facade.commands.undo()
    })
    expect(angleDeg(shapeAt(facade)?.transform ?? IDENTITY_MATRIX)).toBeCloseTo(
      90,
      9
    )
    expect(rotationReadout(utils)).toBe("90°")
  })

  it("unrotated selection reads 0° and Reset changes nothing (reducer no-op)", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape())
    expect(rotationReadout(utils)).toBe("0°")
    const before = facade.store.getSnapshot().document
    act(() => {
      const button = utils.container.querySelector(
        'button[aria-label="Reset rotation"]'
      )
      if (button === null) throw new Error("reset button missing")
      fireEvent.click(button)
    })
    // The reset-rotation reducer no-ops on a rotation-free shape → the SAME
    // document reference → the bus skips the undo-stack push (no empty
    // entry; the commands.test.ts battery pins the reducer side).
    expect(facade.store.getSnapshot().document).toBe(before)
  })

  it("multi-selection: the rotation row stays hidden (the geometry gate)", () => {
    const { facade, utils } = setup()
    addAndSelect(facade, rectShape({ id: "s1" }), rectShape({ id: "s2" }))
    expect(
      utils.container.querySelector('button[aria-label="Reset rotation"]')
    ).toBeNull()
  })
})
