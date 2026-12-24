// SvgEditorPage tests (step 6.8, stage S7 — the page-shell wiring proof):
// the shell renders toolbar + canvas + canvas-size controls; the page-owned
// instance flows toolbar → store → canvas end-to-end in jsdom (a real
// draw gesture through the REAL tools); and two mounted pages are
// independent instances (§3.4 rule 1 — the per-instance factory).
import { act, cleanup, render } from "@testing-library/react"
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
  it("renders toolbar + canvas + canvas-size controls", () => {
    const { container } = render(<SvgEditorPage />)
    expect(container.querySelector('[role="toolbar"]')).not.toBeNull()
    expect(container.querySelector(CANVAS_SELECTOR)).not.toBeNull()
    expect(container.querySelector("#svg-editor-canvas-width")).not.toBeNull()
    // The right column hosts the canvas section (S8/S9 stack above later).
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
})
