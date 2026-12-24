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
