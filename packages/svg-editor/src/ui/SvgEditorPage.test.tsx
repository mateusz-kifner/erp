// @vitest-environment jsdom
// SvgEditorPage tests (step 6.8, stage S7 — the page-shell wiring proof):
// the shell renders toolbar + canvas + canvas-size controls; the page-owned
// instance flows toolbar → store → canvas end-to-end in jsdom (a real
// draw gesture through the REAL tools); and two mounted pages are
// independent instances (§3.4 rule 1 — the per-instance factory).
//
// S10 addition (persistence wiring, §2.1.4): the page owner mounts the
// autosave hook — these tests add (a) STORAGE HYGIENE (the hook flushes a
// pending write on unmount, so one test's draft must never leak into the
// next test's mount-restore) and (b) the page-level restore/persist proofs.
//
// S11 addition (file I/O wiring, §4.1/§4.2 + §7-S11): open → parse → the
// REAL canvas renders the imported document; the §4.2 skip-count and error
// toasts; and the New button's atomic clear (canvas + draft key — the S10
// controller flow through the toolbar button).
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  DRAFT_STORAGE_KEY,
  decodeDraft,
  encodeDraft,
  type EditorDocument,
} from "../index"
import { toast } from "sonner"

import { SvgEditorPage } from "./SvgEditorPage"

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

afterEach(() => {
  cleanup()
  // S10 hygiene: the persistence hook flushes pending writes on unmount —
  // clear the slot so each test mounts against a known-empty draft.
  localStorage.clear()
  vi.clearAllMocks()
  vi.restoreAllMocks()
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
  it("renders toolbar + canvas + the right column (layers + canvas settings when nothing is selected)", () => {
    const { container } = render(<SvgEditorPage />)
    expect(container.querySelector('[role="toolbar"]')).not.toBeNull()
    expect(container.querySelector(CANVAS_SELECTOR)).not.toBeNull()
    expect(container.querySelector("#svg-editor-canvas-width")).not.toBeNull()
    // §5.2 order: layers (S9) above the selection-aware section; TODO 6.14c:
    // with nothing selected that section IS the canvas settings (the
    // Properties section appears only with a selection).
    const aside = container.querySelector("aside")
    const layers = container.querySelector('section[aria-label="Layers"]')
    const canvas = container.querySelector('section[aria-label="Canvas"]')
    expect(aside?.contains(layers)).toBe(true)
    expect(aside?.contains(canvas)).toBe(true)
    expect(layers?.compareDocumentPosition(canvas!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    )
    expect(aside?.querySelector('section[aria-label="Properties"]')).toBeNull()
    // An empty document shows the layers hint (§2.1.5).
    expect(layers?.textContent).toContain("No shapes yet")
  })

  it("right column switches: properties replace canvas settings on selection, return on deselect", () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement
    stubIdentityCtm(svgEl)
    const aside = container.querySelector("aside")
    // Empty document → canvas settings (no Properties section).
    expect(aside?.querySelector('section[aria-label="Canvas"]')).not.toBeNull()
    expect(aside?.querySelector('section[aria-label="Properties"]')).toBeNull()

    // Draw a rect (the draw tool selects the new shape — §3.5 recorded) →
    // the Properties section takes the column's slot.
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')
        ?.click()
    })
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 150 })
    expect(
      aside?.querySelector('section[aria-label="Properties"]')
    ).not.toBeNull()
    expect(aside?.querySelector('section[aria-label="Canvas"]')).toBeNull()

    // Plain click on empty canvas deselects (select tool) → canvas settings
    // return.
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Select"]')
        ?.click()
    })
    firePointer(svgEl, "pointerdown", { clientX: 10, clientY: 10 })
    firePointer(svgEl, "pointerup", { clientX: 10, clientY: 10 })
    expect(aside?.querySelector('section[aria-label="Properties"]')).toBeNull()
    expect(aside?.querySelector('section[aria-label="Canvas"]')).not.toBeNull()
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

// ---------------------------------------------------------------------------
// S10 — draft persistence wiring at the PAGE level (§2.1.4): the page owner
// mounts the autosave hook; a stored draft restores through the REAL canvas
// on mount, and a drawn edit lands in localStorage after the debounce.
// ---------------------------------------------------------------------------

describe("SvgEditorPage: draft persistence wiring (S10)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("restores a stored draft on mount — the REAL canvas renders it", () => {
    const restored: EditorDocument = {
      canvas: { width: 800, height: 600 },
      shapes: [
        {
          id: "s1",
          kind: "rect",
          x: 0,
          y: 0,
          width: 120,
          height: 60,
          style: {
            fill: "#123456",
            stroke: null,
            strokeWidth: 1,
            fillOpacity: 1,
            strokeOpacity: 1,
          },
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s2",
          kind: "rect",
          x: 200,
          y: 0,
          width: 40,
          height: 40,
          style: {
            fill: "#abcdef",
            stroke: null,
            strokeWidth: 1,
            fillOpacity: 1,
            strokeOpacity: 1,
          },
          transform: [1, 0, 0, 1, 0, 0],
        },
      ],
    }
    localStorage.setItem(DRAFT_STORAGE_KEY, encodeDraft(restored, 1))

    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement
    const shapeEls = svgEl.querySelectorAll("[data-editor-shapes] > *")
    expect(shapeEls).toHaveLength(2)
    expect(shapeEls[0]?.getAttribute("fill")).toBe("#123456")
    act(() => {
      vi.advanceTimersByTime(0) // flush the deferred restore toast
    })
    expect(toast.success).toHaveBeenCalledWith("Draft restored")
  })

  it("persists a drawn edit after the debounce window (draw → draft)", () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement
    stubIdentityCtm(svgEl)

    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')
        ?.click()
    })
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 150 })

    // Before the debounce elapses: nothing written yet.
    expect(localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()

    vi.advanceTimersByTime(500)
    const decoded = decodeDraft(localStorage.getItem(DRAFT_STORAGE_KEY))
    expect(decoded?.doc.shapes).toHaveLength(1)
    expect(decoded?.doc.shapes[0]).toMatchObject({
      kind: "rect",
      width: 100,
      height: 50,
    })
  })
})

// ---------------------------------------------------------------------------
// S11 — file I/O wiring at the PAGE level (§4.1/§4.2 + §7-S11): the hidden
// input feeds the REAL parser through file-io into the REAL canvas; the
// skip-count and error toasts are the §4.2 contract; the New button runs
// the S10 controller flow (canvas + draft key cleared together).
// ---------------------------------------------------------------------------

describe("SvgEditorPage: file I/O wiring (S11)", () => {
  /** The fixture the unit tests use — opacity import, transform, path `d`. */
  const FIXTURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
  <rect x="10" y="20" width="100" height="50" fill="#ff0000" fill-opacity="0.5" transform="translate(5, 5)"/>
  <path d="M0 0 C 10 20 30 40 50 60" fill="none" stroke="#123456"/>
</svg>`

  /** Feed a file through the hidden input (jsdom has no FileList setter —
   *  the files property is defined for the change event, Toolbar recipe). */
  function pickFile(container: HTMLElement, name: string, text: string): void {
    const input = container.querySelector<HTMLInputElement>(
      'input[type="file"]'
    ) as HTMLInputElement
    Object.defineProperty(input, "files", {
      value: [new File([text], name, { type: "image/svg+xml" })],
      configurable: true,
    })
    fireEvent.change(input)
  }

  it("open → parse → the REAL canvas renders the imported document", async () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement

    pickFile(container, "fixture.svg", FIXTURE_SVG)

    // FileReader is async — waitFor polls the committed store → bridge →
    // renderer chain (real timers; the writer's debounce is untouched).
    await waitFor(() => {
      expect(svgEl.querySelectorAll("[data-editor-shapes] > *")).toHaveLength(2)
    })
    // The page rect (the canvas surface, 6.14a) follows the imported size.
    const pageBase = svgEl.querySelector("[data-editor-page] rect")
    expect(pageBase?.getAttribute("width")).toBe("400")
    expect(pageBase?.getAttribute("height")).toBe("300")
    const rect = svgEl.querySelector("[data-editor-shapes] rect")
    expect(rect?.getAttribute("fill")).toBe("#ff0000")
    expect(rect?.getAttribute("fill-opacity")).toBe("0.5")
    // §2.1.8 — the path's d lands in the renderer VERBATIM.
    const path = svgEl.querySelector("[data-editor-shapes] path")
    expect(path?.getAttribute("d")).toBe("M0 0 C 10 20 30 40 50 60")
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it("unsupported kinds → the §4.2 counted skip toast; supported shapes import", async () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement

    pickFile(
      container,
      "skips.svg",
      `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
        <rect x="0" y="0" width="10" height="10"/>
        <text x="0" y="10">hello</text>
        <image href="data:image/png;base64,AAAA"/>
      </svg>`
    )

    await waitFor(() => {
      expect(toast.warning).toHaveBeenCalledWith(
        "2 elements skipped (unsupported in v1)"
      )
    })
    expect(svgEl.querySelectorAll("[data-editor-shapes] > *")).toHaveLength(1)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("malformed file → ONE error toast; the document stays untouched", async () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement

    pickFile(container, "broken.svg", "<svg><rect></svg>")

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Could not open the SVG file")
    })
    // Default document, zero shapes — nothing imported (§4.2).
    expect(svgEl.querySelectorAll("[data-editor-shapes] > *")).toHaveLength(0)
    expect(toast.warning).not.toHaveBeenCalled()
  })
})

// Fake-timer block: the New flow's debounce cancel + key removal are
// deterministic only with the writer's timers under test control (the S10
// recipe — setTimeout/clearTimeout only).
describe("SvgEditorPage: New button (S11 × S10 controller)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("clears the canvas AND the draft key in one atomic flow", () => {
    const { container } = render(<SvgEditorPage />)
    const svgEl = container.querySelector(CANVAS_SELECTOR) as SVGSVGElement
    stubIdentityCtm(svgEl)

    // Draw a rect → the debounce writes the draft.
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Rectangle"]')
        ?.click()
    })
    firePointer(svgEl, "pointerdown", { clientX: 100, clientY: 100 })
    firePointer(svgEl, "pointermove", { clientX: 200, clientY: 150 })
    firePointer(svgEl, "pointerup", { clientX: 200, clientY: 150 })
    vi.advanceTimersByTime(500)
    expect(localStorage.getItem(DRAFT_STORAGE_KEY)).not.toBeNull()

    // New → the persistence controller's newDocument() (S10 handoff note
    // 1): fresh default document + NO draft left behind (§2.1.4).
    act(() => {
      container
        .querySelector<HTMLButtonElement>('button[aria-label="New"]')
        ?.click()
    })
    expect(svgEl.querySelectorAll("[data-editor-shapes] > *")).toHaveLength(0)
    expect(localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()
    // The cancelled write never lands later either.
    vi.advanceTimersByTime(5000)
    expect(localStorage.getItem(DRAFT_STORAGE_KEY)).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// S11 a11y/responsive row (§5.4): the announcement regions mount with the
// page (visually hidden, a11y-tree only) and the toolbar wraps on narrow
// viewports (the file cluster +3 buttons overflows without flex-wrap).
// ---------------------------------------------------------------------------

describe("SvgEditorPage: a11y mount (S11)", () => {
  it("mounts the two sr-only aria-live regions (§5.4)", () => {
    const { container } = render(<SvgEditorPage />)
    // sonner is mocked in this file — these are exactly the Announcer's.
    const regions = container.querySelectorAll('[aria-live="polite"]')
    expect(regions).toHaveLength(2)
    for (const region of regions) {
      expect((region as HTMLElement).className).toContain("sr-only")
    }
    // Initial tool is the select tool (Announcer's template).
    expect(regions[1]?.textContent).toBe("Select tool")
  })

  it("the toolbar root carries flex-wrap (narrow-viewport wrap)", () => {
    const { container } = render(<SvgEditorPage />)
    const toolbar = container.querySelector('[role="toolbar"]')
    expect(toolbar?.className).toContain("flex-wrap")
  })
})
