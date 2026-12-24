// SvgEditorPage tests (step 6.8, stage S7 — the page-shell wiring proof):
// the shell renders toolbar + canvas + canvas-size controls; the page-owned
// instance flows toolbar → store → canvas end-to-end in jsdom (a real
// draw gesture through the REAL tools); and two mounted pages are
// independent instances (§3.4 rule 1 — the per-instance factory).
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { SvgEditorPage } from "./SvgEditorPage"

afterEach(() => {
  cleanup()
})

const CANVAS_SELECTOR = 'svg[aria-label="SVG editor canvas"]'

/** jsdom has no PointerEvent — a MouseEvent typed "pointerdown" is the
 * stand-in (React's pointer plugins read the native type; S6 precedent). */
function firePointer(
  el: Element,
  type: "pointerdown" | "pointermove" | "pointerup",
  init: { clientX?: number; clientY?: number } = {}
): void {
  act(() => {
    el.dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        clientX: init.clientX ?? 0,
        clientY: init.clientY ?? 0,
      })
    )
  })
}

function stubIdentityCtm(svgEl: SVGSVGElement): void {
  svgEl.getScreenCTM = (() => ({
    a: 1,
    b: 0,
    c: 0,
    d: 1,
    e: 0,
    f: 0,
  })) as unknown as () => DOMMatrix | null
}

describe("SvgEditorPage: shell", () => {
  it("renders toolbar + canvas + the three right-column sections", () => {
    const { container } = render(<SvgEditorPage />)
    expect(container.querySelector('[role="toolbar"]')).not.toBeNull()
    expect(container.querySelector(CANVAS_SELECTOR)).not.toBeNull()
    expect(container.querySelector("#svg-editor-canvas-width")).not.toBeNull()
    // §5.2 order: layers (S9) above properties (S8) above canvas (§5.2).
    const aside = container.querySelector("aside")
    const layers = container.querySelector('section[aria-label="Layers"]')
    const properties = container.querySelector(
      'section[aria-label="Properties"]'
    )
    expect(aside?.contains(layers)).toBe(true)
    expect(aside?.contains(properties)).toBe(true)
    expect(layers?.compareDocumentPosition(properties!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    // An empty document shows the layers hint (§2.1.5).
    expect(layers?.textContent).toContain("No shapes yet")
    expect(container.textContent).toContain("Canvas")
  })

  it("toolbar → store → canvas end-to-end: a real draw gesture commits a rect", () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement
    stubIdentityCtm(svgEl)

    // Switch tool through the REAL toolbar button (registry-driven UI →
    // bus → bridge → canvas cursor/tool routing).
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')
        ?.click()
    })
    expect(svgEl.style.cursor).toBe("crosshair")

    // Draw (100,100)→(200,150) with the real rect tool.
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 150 })

    const rect = svgEl.querySelector(
      "[data-editor-shapes] [data-id] "
    ) as Element | null
    expect(rect).not.toBeNull()
    expect(rect?.getAttribute("width")).toBe("100")
    expect(rect?.getAttribute("height")).toBe("50")
  })

  it("two mounted pages are independent editor instances (§3.4 rule 1)", () => {
    const first = render(<SvgEditorPage />)
    const second = render(<SvgEditorPage />)
    const svgA = first.container.querySelector(CANVAS_SELECTOR) as SVGSVGElement
    const svgB = second.container.querySelector(
      CANVAS_SELECTOR
    ) as SVGSVGElement
    stubIdentityCtm(svgA)
    stubIdentityCtm(svgB)

    act(() => {
      first.container
        .querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')
        ?.click()
    })
    firePointer(svgA, "pointerdown", { clientX: 10, clientY: 10 })
    firePointer(svgA, "pointermove", { clientX: 60, clientY: 60 })
    firePointer(svgA, "pointerup", { clientX: 60, clientY: 60 })

    expect(svgA.querySelectorAll("[data-editor-shapes] > *")).toHaveLength(1)
    expect(svgB.querySelectorAll("[data-editor-shapes] > *")).toHaveLength(0)
  })

  // The §7-S8 proof: select → restyle → the canvas reflects — hex, opacity
  // (§2.1.6) and numeric geometry (§2.1.7) all commit through the command
  // bus and reach the REAL renderer; toolbar Undo restores geometry.
  it("select → restyle → canvas reflects: hex, opacity and geometry via the panel", () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement
    stubIdentityCtm(svgEl)

    // Draw (100,100)→(200,150) with the real rect tool.
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')
        ?.click()
    })
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 150 })

    const rect = svgEl.querySelector(
      "[data-editor-shapes] [data-id]"
    ) as Element | null
    expect(rect).not.toBeNull()
    expect(rect?.getAttribute("fill")).toBe("#000000")

    // Select tool + a click on the shape selects it (the real select tool's
    // hit-test through the stubbed identity CTM).
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Select"]')
        ?.click()
    })
    firePointer(svgEl, "pointerdown", { clientX: 150, clientY: 125 })
    firePointer(svgEl, "pointerup", { clientX: 150, clientY: 125 })

    // The panel reflects the selected shape (§2.1.3) — hex edit reaches the
    // renderer.
    const hex = container.querySelector<HTMLInputElement>(
      "#svg-editor-fill-hex"
    )
    expect(hex?.value).toBe("#000000")
    act(() => {
      if (hex === null) throw new Error("hex input not rendered")
      fireEvent.change(hex, { target: { value: "#ff0000" } })
      fireEvent.keyDown(hex, { key: "Enter" })
    })
    expect(rect?.getAttribute("fill")).toBe("#ff0000")

    // Opacity (§2.1.6) — fill-opacity lands on the shape.
    const opacity = container.querySelector<HTMLInputElement>(
      "#svg-editor-fill-opacity"
    )
    act(() => {
      if (opacity === null) throw new Error("opacity input not rendered")
      fireEvent.change(opacity, { target: { value: "50" } })
      fireEvent.keyDown(opacity, { key: "Enter" })
    })
    expect(rect?.getAttribute("fill-opacity")).toBe("0.5")

    // Numeric geometry (§2.1.7) — type a width → the shape resizes →
    // toolbar Undo restores it.
    const width = container.querySelector<HTMLInputElement>("#svg-editor-geo-w")
    act(() => {
      if (width === null) throw new Error("geo width input not rendered")
      fireEvent.change(width, { target: { value: "120" } })
      fireEvent.keyDown(width, { key: "Enter" })
    })
    expect(rect?.getAttribute("width")).toBe("120")
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Undo"]')
        ?.click()
    })
    expect(rect?.getAttribute("width")).toBe("100")
  })

  // The §7-S9 proof at page level: the layers panel over the REAL canvas —
  // a top-first list of drawn shapes, click-to-select syncing BOTH ways with
  // the canvas selection through the one `selection` slice, and a z-order
  // button reordering the renderer's DOM children (document order IS z-order,
  // §2.1.5) with ONE undo entry per action.
  it("layers panel ↔ canvas: top-first list, two-way selection, z-order", () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement
    stubIdentityCtm(svgEl)
    const layers = container.querySelector<HTMLElement>(
      'section[aria-label="Layers"]'
    ) as HTMLElement
    const rows = (): (string | null)[] =>
      [...layers.querySelectorAll("[data-layer-id]")].map((el) =>
        el.getAttribute("data-layer-id")
      )

    // Two non-overlapping rects: A (100,100)-(200,150) then B (300,100).
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')
        ?.click()
    })
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 150 })
    firePointer(svgEl, "pointerdown", { clientX: 300, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 400, clientY: 150 })
    firePointer(svgEl, "pointerup", { clientX: 400, clientY: 150 })

    const shapeEls = [
      ...svgEl.querySelectorAll("[data-editor-shapes] > *"),
    ] as Element[]
    expect(shapeEls).toHaveLength(2)
    const idA = shapeEls[0]?.getAttribute("data-id")
    const idB = shapeEls[1]?.getAttribute("data-id")
    // Document order (z-order): A bottom, B top → the panel lists B first.
    expect(rows()).toEqual([idB, idA])

    // -- panel → canvas: click row A → selection + canvas overlay chrome. --
    act(() => {
      layers.querySelector<HTMLElement>(`[data-layer-id="${idA}"]`)?.click()
    })
    expect(
      layers
        .querySelector(`[data-layer-id="${idA}"]`)
        ?.getAttribute("aria-selected")
    ).toBe("true")
    // The renderer's overlay draws the selection chrome.
    expect(
      svgEl.querySelectorAll("[data-editor-overlay] rect").length
    ).toBeGreaterThan(0)
    const geoX = container.querySelector<HTMLInputElement>("#svg-editor-geo-x")
    expect(geoX?.value).toBe("100") // A's x — the properties panel follows

    // -- canvas → panel: click shape B on the canvas (Select tool is the
    //    default) → row B becomes the selected one. --
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Select"]')
        ?.click()
    })
    firePointer(svgEl, "pointerdown", { clientX: 350, clientY: 125 })
    firePointer(svgEl, "pointerup", { clientX: 350, clientY: 125 })
    expect(
      layers
        .querySelector(`[data-layer-id="${idB}"]`)
        ?.getAttribute("aria-selected")
    ).toBe("true")
    expect(
      layers
        .querySelector(`[data-layer-id="${idA}"]`)
        ?.getAttribute("aria-selected")
    ).toBe("false")

    // -- z-order: B is topmost → "Send to back" puts it at the bottom and
    //    the REAL renderer reorders its DOM children. --
    act(() => {
      layers
        .querySelector<HTMLElement>(`[data-layer-id="${idB}"]`)
        ?.querySelector<HTMLButtonElement>('button[aria-label="Send to back"]')
        ?.click()
    })
    const domOrder = (): (string | null)[] =>
      [...svgEl.querySelectorAll("[data-editor-shapes] > *")].map((el) =>
        el.getAttribute("data-id")
      )
    expect(domOrder()).toEqual([idB, idA])
    expect(rows()).toEqual([idA, idB]) // the panel follows the document

    // ONE undo entry per action: a single Undo restores the order.
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Undo"]')
        ?.click()
    })
    expect(domOrder()).toEqual([idA, idB])
  })
})
