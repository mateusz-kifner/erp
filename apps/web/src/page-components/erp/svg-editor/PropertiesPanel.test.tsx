// PropertiesPanel tests (step 6.8, stage S8 — the §7-S8 proof at component
// level): the panel renders from the selection slice; fill/stroke edits
// (hex + None + the ColorArea picker) and the stroke width commit through
// the command bus with the plan's undo semantics (one entry per commit;
// transient coalescing = one entry per picker drag); multi-selection shows
// the §2.1.3 count readout and applies style edits to ALL selected shapes.
//
// Recipes per the S7 handoff: ONE act() per fireEvent in a sequence; the
// ColorArea drag drives mantine useMove with a stubbed getBoundingClientRect
// (jsdom has no layout — the kit guards on rect.width/height) and waits for
// its requestAnimationFrame callback.
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import tinycolor2 from "tinycolor2"

import {
  createDefaultStyle,
  createEditorStore,
  IDENTITY_MATRIX,
  type EditorStoreFacade,
  type RectShape,
} from "@bluevoid/svg-editor"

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

function setup(facade: EditorStoreFacade = createEditorStore()) {
  const utils = render(<PropertiesPanel facade={facade} />)
  return { facade, utils }
}

function addAndSelect(facade: EditorStoreFacade, ...shapes: RectShape[]): void {
  act(() => {
    for (const shape of shapes) {
      facade.commands.dispatch({ type: "add-shape", shape })
    }
    facade.commands.select(shapes.map((s) => s.id))
  })
}

const fillOf = (facade: EditorStoreFacade, index = 0): string | null =>
  facade.store.getSnapshot().document.shapes[index]?.style.fill ?? null

const strokeOf = (facade: EditorStoreFacade, index = 0): string | null =>
  facade.store.getSnapshot().document.shapes[index]?.style.stroke ?? null

const widthOf = (facade: EditorStoreFacade, index = 0): number =>
  facade.store.getSnapshot().document.shapes[index]?.style.strokeWidth ?? -1

function input(
  utils: ReturnType<typeof setup>["utils"],
  id: string
): HTMLInputElement {
  const el = utils.container.querySelector<HTMLInputElement>(`#${id}`)
  if (el === null) throw new Error(`input #${id} not rendered`)
  return el
}

// ---------------------------------------------------------------------------
// Selection-aware rendering
// ---------------------------------------------------------------------------

describe("PropertiesPanel: selection awareness", () => {
  it("no selection → hint and no style controls", () => {
    const { utils } = setup()
    expect(utils.container.textContent).toContain("No selection")
    expect(utils.container.querySelector("#svg-editor-fill-hex")).toBeNull()
    expect(utils.container.querySelector("#svg-editor-stroke-width")).toBeNull()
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
    expect(utils.container.textContent).toContain("No selection")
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
