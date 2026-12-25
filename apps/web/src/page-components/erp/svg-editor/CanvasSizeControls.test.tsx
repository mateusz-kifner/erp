// CanvasSizeControls tests (step 6.8, stage S7 — the §7-S7 "canvas resizes"
// proof at component level): the §2.1.7 commit discipline (Enter/blur
// commit, Escape/invalid revert) + the bus clamp + the preset Select.
//
// Drives the REAL store through the REAL bus; the preset Select is opened
// with the jsdom PointerEvent workaround (a MouseEvent typed "pointerdown"
// — jsdom has no PointerEvent; React reads the native type).
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { createEditorStore } from "@bluevoid/svg-editor"

import { CanvasSizeControls } from "./CanvasSizeControls"

afterEach(() => {
  cleanup()
})

function setup() {
  const facade = createEditorStore()
  const utils = render(<CanvasSizeControls facade={facade} />)
  const width = utils.container.querySelector(
    "#svg-editor-canvas-width"
  ) as HTMLInputElement
  const height = utils.container.querySelector(
    "#svg-editor-canvas-height"
  ) as HTMLInputElement
  return { facade, utils, width, height }
}

/** jsdom has no PointerEvent — a MouseEvent typed "pointerdown" is the
 * stand-in Radix Select's trigger listens for (button 0 = primary). */
function firePointerDown(el: Element): void {
  act(() => {
    el.dispatchEvent(
      new MouseEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
      })
    )
  })
}

function firePointerUp(el: Element): void {
  act(() => {
    el.dispatchEvent(
      new MouseEvent("pointerup", {
        bubbles: true,
        cancelable: true,
        button: 0,
      })
    )
  })
}

describe("CanvasSizeControls: number fields", () => {
  it("shows the current canvas size", () => {
    const { width, height } = setup()
    expect(width.value).toBe("800")
    expect(height.value).toBe("600")
  })

  it("Enter commits; blur commits; the store and fields follow", () => {
    const { facade, width, height } = setup()
    act(() => {
      fireEvent.change(width, { target: { value: "1024" } })
      fireEvent.keyDown(width, { key: "Enter" })
    })
    expect(facade.store.getSnapshot().document.canvas).toEqual({
      width: 1024,
      height: 600,
    })
    expect(width.value).toBe("1024")

    act(() => {
      fireEvent.change(height, { target: { value: "768" } })
      fireEvent.blur(height)
    })
    expect(facade.store.getSnapshot().document.canvas).toEqual({
      width: 1024,
      height: 768,
    })
    expect(height.value).toBe("768")
  })

  it("Escape reverts the draft to the committed value", () => {
    const { facade, width } = setup()
    // One act() per event: the Escape's clearDrafts must FLUSH (re-render
    // with draft=null) before the blur dispatches — otherwise the blur
    // handler's closure still holds the stale draft and commits it (React
    // batching inside a single act() defers the update past the blur).
    act(() => {
      fireEvent.change(width, { target: { value: "1234" } })
    })
    act(() => {
      fireEvent.keyDown(width, { key: "Escape" })
    })
    act(() => {
      fireEvent.blur(width)
    })
    expect(facade.store.getSnapshot().document.canvas.width).toBe(800)
    expect(width.value).toBe("800")
  })

  it("empty/invalid input reverts silently", () => {
    const { facade, width } = setup()
    act(() => {
      fireEvent.change(width, { target: { value: "" } })
      fireEvent.blur(width)
    })
    expect(facade.store.getSnapshot().document.canvas.width).toBe(800)
    expect(width.value).toBe("800")
  })

  it("out-of-range input is clamped by the bus (16–8192, one authority)", () => {
    const { facade, width } = setup()
    act(() => {
      fireEvent.change(width, { target: { value: "5" } })
      fireEvent.keyDown(width, { key: "Enter" })
    })
    expect(facade.store.getSnapshot().document.canvas.width).toBe(16)
    expect(width.value).toBe("16")
  })
})

describe("CanvasSizeControls: presets", () => {
  it("shows the matching preset while the size is a preset", () => {
    const { utils } = setup()
    expect(
      utils.container.querySelector("#svg-editor-canvas-preset")?.textContent
    ).toContain("800 × 600")
  })

  it("picking a preset dispatches set-canvas-size", () => {
    const { facade, utils } = setup()
    const trigger = utils.container.querySelector(
      "#svg-editor-canvas-preset"
    ) as HTMLElement
    firePointerDown(trigger)
    // The trigger's pointerdown installs a document-level capture
    // `pointerup` (once) that preventDefaults the FIRST pointerup — Radix's
    // composeEventHandlers then skips the item's handleSelect. A real click
    // on the trigger releases the pointer there, consuming the listener;
    // model that before clicking the option.
    firePointerUp(trigger)
    const option = [...document.querySelectorAll('[role="option"]')].find(
      (el) => el.textContent?.includes("1920 × 1080")
    )
    if (option === undefined) throw new Error("preset option not rendered")
    firePointerUp(option)
    expect(facade.store.getSnapshot().document.canvas).toEqual({
      width: 1920,
      height: 1080,
    })
    cleanup()
    // The trigger now shows the picked preset (controlled value sync).
    const utils2 = render(<CanvasSizeControls facade={facade} />)
    expect(
      utils2.container.querySelector("#svg-editor-canvas-preset")?.textContent
    ).toContain("1920 × 1080")
  })

  it("a hand-typed size reads as the Custom placeholder", () => {
    const { utils, width } = setup()
    act(() => {
      fireEvent.change(width, { target: { value: "1024" } })
      fireEvent.keyDown(width, { key: "Enter" })
    })
    expect(
      utils.container.querySelector("#svg-editor-canvas-preset")?.textContent
    ).toContain("Custom")
  })
})

// ---------------------------------------------------------------------------
// TODO 6.14a — canvas appearance rows: background paint + checkerboard
// ---------------------------------------------------------------------------

describe("CanvasSizeControls: background (TODO 6.14a)", () => {
  function backgroundSetup() {
    const s = setup()
    const hex = s.utils.container.querySelector(
      "#svg-editor-canvas-background-hex"
    ) as HTMLInputElement
    const color = s.utils.container.querySelector(
      "#svg-editor-canvas-background-color"
    ) as HTMLInputElement
    const none = s.utils.container.querySelector(
      'button[aria-label="Set background to none"]'
    ) as HTMLButtonElement
    return { ...s, hex, color, none }
  }

  it("hex Enter commits the normalized paint (one undo entry)", () => {
    const { facade, hex } = backgroundSetup()
    act(() => {
      fireEvent.change(hex, { target: { value: "  #123456 " } })
      fireEvent.keyDown(hex, { key: "Enter" })
    })
    expect(facade.store.getSnapshot().document.canvas.background).toBe(
      "#123456"
    )
    expect(hex.value).toBe("#123456")
    expect(facade.store.getSnapshot().canUndo).toBe(true)
  })

  it("keeps alpha in 8-digit hex paints — the checkerboard's reason to exist (TODO 6.14a)", () => {
    const { facade, hex } = backgroundSetup()
    act(() => {
      fireEvent.change(hex, { target: { value: "#ff000080" } })
      fireEvent.keyDown(hex, { key: "Enter" })
    })
    // toHexString() would silently drop the alpha — the commit must not.
    expect(facade.store.getSnapshot().document.canvas.background).toBe(
      "#ff000080"
    )
    expect(hex.value).toBe("#ff000080")
  })

  it("invalid/empty hex reverts silently; None clears the paint", () => {
    const { facade, hex, none } = backgroundSetup()
    act(() => {
      fireEvent.change(hex, { target: { value: "#123456" } })
      fireEvent.keyDown(hex, { key: "Enter" })
    })
    act(() => {
      fireEvent.change(hex, { target: { value: "not-a-color" } })
      fireEvent.blur(hex)
    })
    expect(facade.store.getSnapshot().document.canvas.background).toBe(
      "#123456"
    )
    act(() => {
      fireEvent.click(none)
    })
    expect(facade.store.getSnapshot().document.canvas.background).toBe(null)
    expect(hex.value).toBe("")
  })

  it("the native color input commits live (transient) and blurs close the gesture", () => {
    const { facade, color } = backgroundSetup()
    act(() => {
      fireEvent.change(color, { target: { value: "#ff0000" } })
      fireEvent.change(color, { target: { value: "#ff8800" } })
    })
    // Live drags coalesce: the LIVE value is on the document…
    expect(facade.store.getSnapshot().document.canvas.background).toBe(
      "#ff8800"
    )
    // …and the whole scrub is ONE undo entry (first transient pushed the
    // pre-scrub document; later transients moved the pending state).
    facade.commands.endGesture()
    facade.commands.undo()
    expect(
      facade.store.getSnapshot().document.canvas.background ?? null
    ).toBe(null)
  })
})

describe("CanvasSizeControls: checkerboard (TODO 6.14a)", () => {
  it("the switch toggles the view flag and never touches undo", () => {
    const { facade, utils } = setup()
    const sw = utils.container.querySelector(
      "#svg-editor-canvas-checkerboard"
    ) as HTMLElement
    expect(sw.getAttribute("aria-checked")).toBe("false")
    act(() => {
      fireEvent.click(sw)
    })
    expect(facade.store.getSnapshot().view.showCheckerboard).toBe(true)
    expect(facade.store.getSnapshot().canUndo).toBe(false)
    act(() => {
      fireEvent.click(sw)
    })
    expect(facade.store.getSnapshot().view.showCheckerboard).toBe(false)
  })
})
