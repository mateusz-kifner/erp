// @vitest-environment jsdom
// CanvasSizeControls tests (step 6.8, stage S7 — the §7-S7 "canvas resizes"
// proof at component level): the §2.1.7 commit discipline (Enter/blur
// commit, Escape/invalid revert) + the bus clamp + the preset Select.
//
// Drives the REAL store through the REAL bus; the preset Select is opened
// with the jsdom PointerEvent workaround (a MouseEvent typed "pointerdown"
// — jsdom has no PointerEvent; React reads the native type).
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { createEditorStore } from "../index"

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
// TODO 6.14f — background TYPE selector + the per-type controls (color,
// gradient, image). The controls are conditional on the document's current
// background kind, so each group seeds its state through the bus first.
// ---------------------------------------------------------------------------

/** Open the type Select and pick the option whose text includes `label`,
 *  using the jsdom PointerEvent workaround (firePointerDown/Up above). */
function pickBackgroundType(
  utils: ReturnType<typeof render>,
  label: string
): void {
  const trigger = utils.container.querySelector(
    "#svg-editor-canvas-background-type"
  ) as HTMLElement
  firePointerDown(trigger)
  firePointerUp(trigger)
  const option = [...document.querySelectorAll('[role="option"]')].find(
    (el) => el.textContent?.includes(label)
  )
  if (option === undefined) {
    throw new Error(`background type option "${label}" not rendered`)
  }
  firePointerUp(option)
}

/** Seed a COLOR background through the bus (so the color controls render),
 *  then hand back the rendered inputs. */
function colorSetup(seed = "#000000") {
  const s = setup()
  act(() => {
    s.facade.commands.dispatch({
      type: "set-canvas-background",
      background: { kind: "color", color: seed },
    })
  })
  const hex = s.utils.container.querySelector(
    "#svg-editor-canvas-background-hex"
  ) as HTMLInputElement
  const color = s.utils.container.querySelector(
    "#svg-editor-canvas-background-color"
  ) as HTMLInputElement
  return { ...s, hex, color }
}

/** Seed a GRADIENT background through the bus, then hand back the inputs. */
function gradientSetup(angle = 90, from = "#ff0000", to = "#0000ff") {
  const s = setup()
  act(() => {
    s.facade.commands.dispatch({
      type: "set-canvas-background",
      background: { kind: "gradient", angle, from, to },
    })
  })
  const angleInput = s.utils.container.querySelector(
    "#svg-editor-canvas-background-angle"
  ) as HTMLInputElement
  const fromInput = s.utils.container.querySelector(
    "#svg-editor-canvas-background-gradient-from"
  ) as HTMLInputElement
  return { ...s, angleInput, fromInput }
}

/** Seed an IMAGE background through the bus, then hand back the controls. */
function imageSetup(fit: "cover" | "contain" | "stretch" = "cover") {
  const s = setup()
  act(() => {
    s.facade.commands.dispatch({
      type: "set-canvas-background",
      background: { kind: "image", src: "data:image/png;base64,AAAA", fit },
    })
  })
  const button = s.utils.container.querySelector(
    "#svg-editor-canvas-background-image-button"
  ) as HTMLButtonElement
  const input = s.utils.container.querySelector(
    "#svg-editor-canvas-background-image"
  ) as HTMLInputElement
  return { ...s, button, input }
}

describe("CanvasSizeControls: background type selector (TODO 6.14f)", () => {
  it("defaults to None: no background, no per-type controls, file input still mounted", () => {
    const { facade, utils } = setup()
    expect(
      facade.store.getSnapshot().document.canvas.background ?? null
    ).toBe(null)
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-type")
        ?.textContent
    ).toContain("None")
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-hex")
    ).toBeNull()
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-angle")
    ).toBeNull()
    // The hidden file input is ALWAYS mounted — the Select can trigger it even
    // before any image exists.
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-image")
    ).not.toBeNull()
  })

  it("selecting Color seeds an opaque white paint and reveals the color controls", () => {
    const { facade, utils } = setup()
    pickBackgroundType(utils, "Color")
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "color",
      color: "#ffffff",
    })
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-hex")
    ).not.toBeNull()
  })

  it("selecting Gradient seeds a 90° white→black ramp and reveals the gradient controls", () => {
    const { facade, utils } = setup()
    pickBackgroundType(utils, "Gradient")
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "gradient",
      angle: 90,
      from: "#ffffff",
      to: "#000000",
    })
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-angle")
    ).not.toBeNull()
  })

  it("selecting None clears the paint (and the controls vanish)", () => {
    const { facade, utils } = setup()
    act(() => {
      facade.commands.dispatch({
        type: "set-canvas-background",
        background: { kind: "color", color: "#123456" },
      })
    })
    pickBackgroundType(utils, "None")
    expect(
      facade.store.getSnapshot().document.canvas.background ?? null
    ).toBe(null)
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-hex")
    ).toBeNull()
  })

  it("selecting Image opens the file picker WITHOUT committing (the controlled Select must not lie)", () => {
    const { facade, utils } = setup()
    const input = utils.container.querySelector(
      "#svg-editor-canvas-background-image"
    ) as HTMLInputElement
    const click = vi.spyOn(input, "click").mockImplementation(() => {})
    pickBackgroundType(utils, "Image")
    expect(click).toHaveBeenCalled()
    // No file chosen → the background is untouched; the Select snaps back to
    // None on the next render (a controlled Select never shows a type the
    // document doesn't hold).
    expect(
      facade.store.getSnapshot().document.canvas.background ?? null
    ).toBe(null)
    expect(
      utils.container.querySelector("#svg-editor-canvas-background-type")
        ?.textContent
    ).toContain("None")
  })
})

describe("CanvasSizeControls: color background controls (TODO 6.14f)", () => {
  it("hex Enter commits the normalized paint (one undo entry)", () => {
    const { facade, hex } = colorSetup("#000000")
    act(() => {
      fireEvent.change(hex, { target: { value: "  #123456 " } })
      fireEvent.keyDown(hex, { key: "Enter" })
    })
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "color",
      color: "#123456",
    })
    expect(hex.value).toBe("#123456")
    expect(facade.store.getSnapshot().canUndo).toBe(true)
  })

  it("keeps alpha in 8-digit hex paints — the checkerboard's reason to exist (TODO 6.14a)", () => {
    const { facade, hex } = colorSetup("#000000")
    act(() => {
      fireEvent.change(hex, { target: { value: "#ff000080" } })
      fireEvent.keyDown(hex, { key: "Enter" })
    })
    // toHexString() would silently drop the alpha — the commit must not.
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "color",
      color: "#ff000080",
    })
    expect(hex.value).toBe("#ff000080")
  })

  it("invalid/empty hex reverts silently (the committed paint stays)", () => {
    const { facade, hex } = colorSetup("#123456")
    act(() => {
      fireEvent.change(hex, { target: { value: "not-a-color" } })
      fireEvent.blur(hex)
    })
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "color",
      color: "#123456",
    })
    expect(hex.value).toBe("#123456")
  })

  it("the native color input commits live (transient); undo restores the pre-scrub paint", () => {
    const { facade, color } = colorSetup("#123456")
    act(() => {
      fireEvent.change(color, { target: { value: "#ff0000" } })
      fireEvent.change(color, { target: { value: "#ff8800" } })
    })
    // The LIVE value is on the document…
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "color",
      color: "#ff8800",
    })
    // …and the whole scrub is ONE undo entry: undo returns to the seed.
    facade.commands.endGesture()
    facade.commands.undo()
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "color",
      color: "#123456",
    })
  })
})

describe("CanvasSizeControls: gradient background controls (TODO 6.14f)", () => {
  it("the angle field commits on Enter", () => {
    const { facade, angleInput } = gradientSetup(90)
    act(() => {
      fireEvent.change(angleInput, { target: { value: "45" } })
      fireEvent.keyDown(angleInput, { key: "Enter" })
    })
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "gradient",
      angle: 45,
      from: "#ff0000",
      to: "#0000ff",
    })
    expect(angleInput.value).toBe("45")
  })

  it("the bus folds a typed angle into [0, 360) (400° → 40°)", () => {
    const { facade, angleInput } = gradientSetup(90)
    act(() => {
      fireEvent.change(angleInput, { target: { value: "400" } })
      fireEvent.keyDown(angleInput, { key: "Enter" })
    })
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "gradient",
      angle: 40,
      from: "#ff0000",
      to: "#0000ff",
    })
    expect(angleInput.value).toBe("40")
  })

  it("a stop swatch scrubs live (transient), preserves the other stop + angle, and undoes as one entry", () => {
    const { facade, fromInput } = gradientSetup(90, "#ff0000", "#0000ff")
    act(() => {
      fireEvent.change(fromInput, { target: { value: "#00ff00" } })
    })
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "gradient",
      angle: 90,
      from: "#00ff00",
      to: "#0000ff",
    })
    facade.commands.endGesture()
    facade.commands.undo()
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "gradient",
      angle: 90,
      from: "#ff0000",
      to: "#0000ff",
    })
  })
})

describe("CanvasSizeControls: image background controls (TODO 6.14f)", () => {
  it("picking an image file commits a self-contained data-URI paint (fit defaults to cover)", async () => {
    const { facade, utils } = setup()
    const input = utils.container.querySelector(
      "#svg-editor-canvas-background-image"
    ) as HTMLInputElement
    const file = new File(["x"], "test.png", { type: "image/png" })
    // `files` is read-only on the input — shadow it with the picked file.
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    })
    await act(async () => {
      fireEvent.change(input)
      // Flush jsdom's async FileReader: poll the store until the commit lands.
      for (let i = 0; i < 200; i++) {
        const bg = facade.store.getSnapshot().document.canvas.background
        if (bg !== null && bg !== undefined) break
        await new Promise((r) => setTimeout(r, 1))
      }
    })
    const bg = facade.store.getSnapshot().document.canvas.background ?? null
    if (bg === null) throw new Error("image background was not committed")
    expect(bg.kind).toBe("image")
    if (bg.kind === "image") {
      // base64 of the single byte "x" — self-contained, no external URL.
      expect(bg.src).toBe("data:image/png;base64,eA==")
      expect(bg.fit).toBe("cover")
    }
  })

  it("the fit selector commits a discrete fit change (preserving the chosen src)", () => {
    const { facade, utils } = imageSetup("cover")
    const trigger = utils.container.querySelector(
      "#svg-editor-canvas-background-image-fit"
    ) as HTMLElement
    firePointerDown(trigger)
    firePointerUp(trigger)
    const option = [...document.querySelectorAll('[role="option"]')].find(
      (el) => el.textContent?.includes("Contain")
    )
    if (option === undefined) throw new Error("fit option not rendered")
    firePointerUp(option)
    expect(facade.store.getSnapshot().document.canvas.background).toEqual({
      kind: "image",
      src: "data:image/png;base64,AAAA",
      fit: "contain",
    })
  })

  it("the Change image… button re-opens the file picker", () => {
    const { utils } = imageSetup("cover")
    const input = utils.container.querySelector(
      "#svg-editor-canvas-background-image"
    ) as HTMLInputElement
    const click = vi.spyOn(input, "click").mockImplementation(() => {})
    act(() => {
      fireEvent.click(
        utils.container.querySelector(
          "#svg-editor-canvas-background-image-button"
        ) as HTMLElement
      )
    })
    expect(click).toHaveBeenCalled()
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
