// Renderer tests (step 6.8, stage S6 — plan §3.7 + the §7-S6 proof bar).
//
// Two proof layers, per the §7-S6 row:
//   1. BEHAVIOUR: real store (createEditorStore + command bus) → real
//      renderer.sync/syncOverlay → attribute assertions on the live DOM.
//      jsdom has NO getBBox/getScreenCTM/DOMMatrix (§1.3), so the banned
//      layout-bound APIs would THROW here — a green suite is the
//      by-construction ban-list proof (§1.3 consequence 1).
//   2. STATIC: a token scan of renderer.ts source for every banned
//      dot-paren API form, plus a single-consumer scan (§3.7: renderer.ts
//      is the ONLY @svgdotjs/svg.js consumer in app source).
import { readFileSync, readdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, it } from "vitest"

import {
  createDefaultStyle,
  createEditorStore,
  rotationAround,
  DEFAULT_GRID_SIZE,
  HANDLE_HIT_RADIUS,
  IDENTITY_MATRIX,
  ROTATE_HANDLE_OFFSET,
} from "@bluevoid/svg-editor"
import type {
  EditorDocument,
  EditorStoreFacade,
  EllipseShape,
  LineShape,
  PathShape,
  PolygonShape,
  PolylineShape,
  RectShape,
  Shape,
} from "@bluevoid/svg-editor"

import { createRenderer } from "./renderer"
import type { SvgEditorRenderer } from "./renderer"

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

const hosts: HTMLDivElement[] = []

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove()
})

interface Harness {
  svgEl: SVGSVGElement
  facade: EditorStoreFacade
  renderer: SvgEditorRenderer
}

function mountSvg(svgEl?: SVGSVGElement): {
  host: HTMLDivElement
  svgEl: SVGSVGElement
} {
  const host = document.createElement("div")
  document.body.appendChild(host)
  hosts.push(host)
  const el =
    svgEl ?? document.createElementNS("http://www.w3.org/2000/svg", "svg")
  host.appendChild(el)
  return { host, svgEl: el }
}

function mount(): Harness {
  const { svgEl } = mountSvg()
  const facade = createEditorStore()
  const renderer = createRenderer(svgEl)
  return { svgEl, facade, renderer }
}

const sync = (h: Harness) => h.renderer.sync(h.facade.store.getSnapshot())

function shapeEl(svgEl: SVGSVGElement, id: string): Element | null {
  return svgEl.querySelector(`[data-editor-shapes] [data-id="${id}"]`)
}

function overlayEl(svgEl: SVGSVGElement): Element {
  const g = svgEl.querySelector("[data-editor-overlay]")
  if (g === null) throw new Error("overlay group missing")
  return g as Element
}

function gridEl(svgEl: SVGSVGElement): Element {
  const g = svgEl.querySelector("[data-editor-grid]")
  if (g === null) throw new Error("grid group missing")
  return g as Element
}

/** The page-surface group (TODO 6.14a/6.14f): base rect, paint rect, image
 *  element, border rect. `pageRects` returns just the three rects (the image
 *  is an <image>, not a rect). */
function pageEl(svgEl: SVGSVGElement): Element {
  const g = svgEl.querySelector("[data-editor-page]")
  if (g === null) throw new Error("page group missing")
  return g as Element
}

const pageRects = (svgEl: SVGSVGElement): Element[] => [
  ...pageEl(svgEl).querySelectorAll("rect"),
]

function rect(overrides: Partial<RectShape> = {}): RectShape {
  return {
    id: "r1",
    kind: "rect",
    x: 50,
    y: 50,
    width: 100,
    height: 100,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  }
}

function addShape(h: Harness, shape: Shape): void {
  h.facade.commands.dispatch({ type: "add-shape", shape })
  sync(h)
}

// ---------------------------------------------------------------------------
// 1. State → attributes, per kind (§4.1 discipline mirrored in the DOM)
// ---------------------------------------------------------------------------

describe("renderer: shape attribute mapping", () => {
  it("rect → x/y/width/height + default paint, identity transform omitted", () => {
    const h = mount()
    addShape(h, rect({ x: 10, y: 20, width: 30, height: 40 }))
    const el = shapeEl(h.svgEl, "r1")
    expect(el).not.toBeNull()
    expect(el?.getAttribute("x")).toBe("10")
    expect(el?.getAttribute("y")).toBe("20")
    expect(el?.getAttribute("width")).toBe("30")
    expect(el?.getAttribute("height")).toBe("40")
    // Default style: fill black (SVG initial), stroke null → "none" (§4.1).
    expect(el?.getAttribute("fill")).toBe("#000000")
    expect(el?.getAttribute("stroke")).toBe("none")
    expect(el?.getAttribute("stroke-width")).toBe("1")
    // Opacity 1 → attribute OMITTED (§2.1.6 / serializer discipline).
    expect(el?.hasAttribute("fill-opacity")).toBe(false)
    expect(el?.hasAttribute("stroke-opacity")).toBe(false)
    // Identity → NO transform attribute (untransform, not a written matrix).
    expect(el?.hasAttribute("transform")).toBe(false)
  })

  it("ellipse → cx/cy/rx/ry; line → x1/y1/x2/y2", () => {
    const h = mount()
    const ellipse: EllipseShape = {
      id: "e1",
      kind: "ellipse",
      cx: 12,
      cy: 34,
      rx: 5,
      ry: 6,
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    }
    const line: LineShape = {
      id: "l1",
      kind: "line",
      x1: 1,
      y1: 2,
      x2: 3,
      y2: 4,
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    }
    addShape(h, ellipse)
    addShape(h, line)
    const e = shapeEl(h.svgEl, "e1")
    expect(e?.getAttribute("cx")).toBe("12")
    expect(e?.getAttribute("cy")).toBe("34")
    expect(e?.getAttribute("rx")).toBe("5")
    expect(e?.getAttribute("ry")).toBe("6")
    const l = shapeEl(h.svgEl, "l1")
    expect(l?.getAttribute("x1")).toBe("1")
    expect(l?.getAttribute("y1")).toBe("2")
    expect(l?.getAttribute("x2")).toBe("3")
    expect(l?.getAttribute("y2")).toBe("4")
  })

  it("path → d VERBATIM + fill-rule (§2.1.8 — the renderer never normalizes)", () => {
    const h = mount()
    const d = "M 10 10 L 20 20  Q 30 40, 50 50 Z" // odd spacing on purpose
    const path: PathShape = {
      id: "p1",
      kind: "path",
      d,
      fillRule: "evenodd",
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    }
    addShape(h, path)
    const el = shapeEl(h.svgEl, "p1")
    expect(el?.getAttribute("d")).toBe(d) // exact string equality
    expect(el?.getAttribute("fill-rule")).toBe("evenodd")
  })

  it("polyline/polygon → plot() points attribute", () => {
    const h = mount()
    const points: readonly (readonly [number, number])[] = [
      [10, 10],
      [20.5, 30],
    ]
    const polyline: PolylineShape = {
      id: "pl1",
      kind: "polyline",
      points,
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    }
    const polygon: PolygonShape = {
      id: "pg1",
      kind: "polygon",
      points,
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    }
    addShape(h, polyline)
    addShape(h, polygon)
    expect(shapeEl(h.svgEl, "pl1")?.getAttribute("points")).toBe(
      "10,10 20.5,30"
    )
    expect(shapeEl(h.svgEl, "pg1")?.getAttribute("points")).toBe(
      "10,10 20.5,30"
    )
  })

  it("numbers round to 3 decimals (§4.1 mirrored)", () => {
    const h = mount()
    addShape(h, rect({ x: 1.23456, y: 2.34549, width: 3, height: 4 }))
    const el = shapeEl(h.svgEl, "r1")
    expect(el?.getAttribute("x")).toBe("1.235")
    expect(el?.getAttribute("y")).toBe("2.345")
  })

  it('fill/stroke null → "none"; opacities < 1 land on the attribute', () => {
    const h = mount()
    addShape(
      h,
      rect({
        style: {
          fill: null,
          stroke: null,
          strokeWidth: 2.5,
          fillOpacity: 0.5,
          strokeOpacity: 0.25,
        },
      })
    )
    const el = shapeEl(h.svgEl, "r1")
    expect(el?.getAttribute("fill")).toBe("none")
    expect(el?.getAttribute("stroke")).toBe("none")
    expect(el?.getAttribute("stroke-width")).toBe("2.5")
    expect(el?.getAttribute("fill-opacity")).toBe("0.5")
    expect(el?.getAttribute("stroke-opacity")).toBe("0.25")
  })

  it("non-identity transform → matrix(a,b,c,d,e,f); back to identity → removed", () => {
    const h = mount()
    addShape(h, rect({ transform: [1, 0, 0, 1, 5, 7] }))
    let el = shapeEl(h.svgEl, "r1")
    expect(el?.getAttribute("transform")).toBe("matrix(1,0,0,1,5,7)")
    // Transform back to identity via the bus → attribute REMOVED (no residue).
    h.facade.commands.dispatch({
      type: "transform-shapes",
      changes: [{ id: "r1", matrix: IDENTITY_MATRIX }],
    })
    sync(h)
    el = shapeEl(h.svgEl, "r1")
    expect(el?.hasAttribute("transform")).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 2. Keyed reconciliation (§3.7 — Map<id, element>, document order = z-order)
// ---------------------------------------------------------------------------

describe("renderer: keyed reconciliation", () => {
  it("update keeps the SAME DOM node (keyed, not re-created)", () => {
    const h = mount()
    addShape(h, rect({ id: "r1" }))
    const before = shapeEl(h.svgEl, "r1")
    h.facade.commands.dispatch({
      type: "update-shape-geometry",
      id: "r1",
      geometry: { x: 99 },
    })
    sync(h)
    const after = shapeEl(h.svgEl, "r1")
    expect(after).toBe(before) // identity — the node was reused
    expect(after?.getAttribute("x")).toBe("99")
  })

  it("delete removes only the gone id", () => {
    const h = mount()
    addShape(h, rect({ id: "r1" }))
    addShape(h, rect({ id: "r2" }))
    h.facade.commands.dispatch({ type: "delete-shapes", ids: ["r1"] })
    sync(h)
    expect(shapeEl(h.svgEl, "r1")).toBeNull()
    expect(shapeEl(h.svgEl, "r2")).not.toBeNull()
  })

  it("reorder-shapes → DOM order follows document order (z-order)", () => {
    const h = mount()
    addShape(h, rect({ id: "a" }))
    addShape(h, rect({ id: "b" }))
    addShape(h, rect({ id: "c" }))
    h.facade.commands.dispatch({
      type: "reorder-shapes",
      action: "to-front",
      ids: ["a"],
    })
    sync(h)
    const order = [
      ...h.svgEl.querySelectorAll("[data-editor-shapes] [data-id]"),
    ].map((el) => el.getAttribute("data-id"))
    expect(order).toEqual(["b", "c", "a"])
  })

  it("reset() replaces the document wholesale", () => {
    const h = mount()
    addShape(h, rect({ id: "r1" }))
    addShape(h, rect({ id: "r2" }))
    h.facade.commands.reset()
    sync(h)
    expect(
      h.svgEl.querySelector("[data-editor-shapes]")?.childElementCount
    ).toBe(0)
  })

  it("kind mismatch on a live id re-creates defensively (reset/import path)", () => {
    const h = mount()
    addShape(h, rect({ id: "x" }))
    const doc: EditorDocument = {
      canvas: { width: 800, height: 600 },
      shapes: [
        {
          id: "x",
          kind: "ellipse",
          cx: 5,
          cy: 6,
          rx: 7,
          ry: 8,
          style: createDefaultStyle(),
          transform: IDENTITY_MATRIX,
        },
      ],
    }
    h.facade.commands.reset(doc)
    sync(h)
    const el = shapeEl(h.svgEl, "x")
    expect(el?.nodeName.toLowerCase()).toBe("ellipse")
    expect(el?.getAttribute("cx")).toBe("5")
    expect(el?.hasAttribute("width")).toBe(false) // stale rect attrs gone
  })

  it("sync() short-circuits when document+view references are unchanged", () => {
    const h = mount()
    addShape(h, rect({ id: "r1" }))
    const el = shapeEl(h.svgEl, "r1")
    // Corrupt the DOM behind the renderer's back…
    el?.setAttribute("x", "999")
    // …then commit a SELECTION-only change: new state reference, but the
    // same document+view references → the O(1) short-circuit must skip
    // the rewrite (recorded §3.7 judgment; gestures stay cheap).
    h.facade.commands.select(["r1"])
    sync(h)
    expect(shapeEl(h.svgEl, "r1")?.getAttribute("x")).toBe("999")
  })
})

// ---------------------------------------------------------------------------
// 3. Structure + overlay isolation (§3.7 ownership split)
// ---------------------------------------------------------------------------

describe("renderer: structure", () => {
  it("children: page group < grid group < shapes group < overlay group < defs", () => {
    const h = mount()
    const kinds = [...h.svgEl.children].map((el) => {
      if (el.hasAttribute("data-editor-page")) return "page"
      if (el.hasAttribute("data-editor-grid")) return "grid"
      if (el.hasAttribute("data-editor-shapes")) return "shapes"
      if (el.hasAttribute("data-editor-overlay")) return "overlay"
      return el.nodeName.toLowerCase()
    })
    expect(kinds).toEqual(["page", "grid", "shapes", "overlay", "defs"])
  })

  it("sync() never touches the overlay group (gesture chrome survives)", () => {
    const h = mount()
    addShape(h, rect({ id: "r1" }))
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), {
      marquee: { x: 0, y: 0, width: 10, height: 10 },
    })
    // A document commit + sync must not clear the mid-gesture marquee.
    addShape(h, rect({ id: "r2" }))
    expect(overlayEl(h.svgEl).querySelectorAll("rect").length).toBe(1)
  })

  it("destroy() removes owned nodes and is idempotent", () => {
    const h = mount()
    addShape(h, rect({ id: "r1" }))
    h.renderer.destroy()
    expect(h.svgEl.childElementCount).toBe(0)
    expect(() => h.renderer.destroy()).not.toThrow()
  })

  it("destroy() keeps a PRE-EXISTING defs (never removes foreign nodes)", () => {
    const { svgEl } = mountSvg()
    const foreignDefs = document.createElementNS(
      "http://www.w3.org/2000/svg",
      "defs"
    )
    svgEl.appendChild(foreignDefs)
    const facade = createEditorStore()
    const renderer = createRenderer(svgEl)
    renderer.sync(facade.store.getSnapshot())
    renderer.destroy()
    expect(svgEl.contains(foreignDefs)).toBe(true)
    expect(svgEl.childElementCount).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// 4. Grid (§2.1.2 — one pattern + one filled rect; toggle flips display)
// ---------------------------------------------------------------------------

describe("renderer: grid", () => {
  it("hidden by default (showGrid false → display none), toggle flips display", () => {
    const h = mount()
    sync(h)
    expect(gridEl(h.svgEl).getAttribute("display")).toBe("none")
    h.facade.commands.setView({ showGrid: true })
    sync(h)
    expect(gridEl(h.svgEl).hasAttribute("display")).toBe(false)
    h.facade.commands.setView({ showGrid: false })
    sync(h)
    expect(gridEl(h.svgEl).getAttribute("display")).toBe("none")
  })

  it("exactly one pattern#svg-editor-grid, userSpaceOnUse, sized gridSize", () => {
    const h = mount()
    sync(h)
    const patterns = h.svgEl.querySelectorAll('pattern[id="svg-editor-grid"]')
    expect(patterns.length).toBe(1)
    const pattern = patterns[0]
    expect(pattern?.getAttribute("patternUnits")).toBe("userSpaceOnUse")
    expect(pattern?.getAttribute("width")).toBe(String(DEFAULT_GRID_SIZE))
    expect(pattern?.getAttribute("height")).toBe(String(DEFAULT_GRID_SIZE))
  })

  it("grid rect fills the pattern over the full canvas", () => {
    const h = mount()
    sync(h)
    const gridRect = gridEl(h.svgEl).querySelector("rect")
    expect(gridRect?.getAttribute("fill")).toBe("url(#svg-editor-grid)")
    expect(gridRect?.getAttribute("width")).toBe("800")
    expect(gridRect?.getAttribute("height")).toBe("600")
    h.facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    sync(h)
    expect(gridRect?.getAttribute("width")).toBe("640")
    expect(gridRect?.getAttribute("height")).toBe("480")
  })

  it("gridSize change re-pitches the pattern tile; stroke stays screen-constant", () => {
    const h = mount()
    sync(h)
    // The grid path lives in the pattern inside <defs> — NOT in the grid
    // group (the group holds only the single filled rect).
    const gridPath = h.svgEl.querySelector("pattern path")
    expect(gridPath?.getAttribute("d")).toBe("M 10 0 H 0 V 10")
    expect(gridPath?.getAttribute("stroke-width")).toBe("1") // 1/zoom, zoom 1
    h.facade.commands.setView({ gridSize: 20 })
    sync(h)
    const pattern = h.svgEl.querySelector("pattern")
    expect(pattern?.getAttribute("width")).toBe("20")
    expect(gridPath?.getAttribute("d")).toBe("M 20 0 H 0 V 20")
    h.facade.commands.setView({ zoom: 2 })
    sync(h)
    expect(gridPath?.getAttribute("stroke-width")).toBe("0.5") // 1/zoom
  })
})

// ---------------------------------------------------------------------------
// 4b. Page surface (TODO 6.14a/6.14f — background paint + checkerboard + edge)
// ---------------------------------------------------------------------------

describe("renderer: page surface (TODO 6.14a/6.14f)", () => {
  it("default: white paper base, no color rect, edge stroke at 1/zoom", () => {
    const h = mount()
    sync(h)
    const [base, color, border] = pageRects(h.svgEl)
    expect(base?.getAttribute("fill")).toBe("#ffffff")
    expect(base?.getAttribute("width")).toBe("800")
    expect(base?.getAttribute("height")).toBe("600")
    expect(color?.hasAttribute("display")).toBe(true) // hidden while no paint
    expect(color?.getAttribute("display")).toBe("none")
    expect(border?.getAttribute("fill")).toBe("none")
    expect(border?.getAttribute("stroke-width")).toBe("1")
  })

  it("background paint shows as a color rect over the base; None hides it", () => {
    const h = mount()
    h.facade.commands.dispatch({
      type: "set-canvas-background",
      background: { kind: "color", color: "#123456" },
    })
    sync(h)
    const [base, color] = pageRects(h.svgEl)
    expect(color?.getAttribute("fill")).toBe("#123456")
    expect(color?.hasAttribute("display")).toBe(false)
    expect(base?.getAttribute("fill")).toBe("#ffffff") // base stays paper
    // The image element stays hidden while the paint is a color.
    expect(pageEl(h.svgEl).querySelector("image")?.getAttribute("display")).toBe(
      "none"
    )
    h.facade.commands.dispatch({
      type: "set-canvas-background",
      background: null,
    })
    sync(h)
    expect(pageRects(h.svgEl)[1]?.getAttribute("display")).toBe("none")
  })

  it("gradient background → paint rect references the shared linearGradient; stops + geometry follow the angle", () => {
    const h = mount()
    h.facade.commands.dispatch({
      type: "set-canvas-background",
      background: { kind: "gradient", angle: 90, from: "#ff0000", to: "#0000ff" },
    })
    sync(h)
    const [, paint] = pageRects(h.svgEl)
    expect(paint?.getAttribute("fill")).toBe("url(#svg-editor-canvas-bg)")
    expect(paint?.hasAttribute("display")).toBe(false)
    // The image element stays hidden while the paint is a gradient.
    expect(pageEl(h.svgEl).querySelector("image")?.getAttribute("display")).toBe(
      "none"
    )
    const gradient = h.svgEl.querySelector(
      'linearGradient[id="svg-editor-canvas-bg"]'
    )
    expect(gradient).not.toBeNull()
    expect(gradient?.getAttribute("gradientUnits")).toBe("userSpaceOnUse")
    // 800×600 at 90°: the ramp runs (400,0) → (400,600), centered horizontally.
    expect(gradient?.getAttribute("x1")).toBe("400")
    expect(gradient?.getAttribute("y1")).toBe("0")
    expect(gradient?.getAttribute("x2")).toBe("400")
    expect(gradient?.getAttribute("y2")).toBe("600")
    const stops = gradient?.querySelectorAll("stop")
    expect(stops?.length).toBe(2)
    expect(stops?.[0]?.getAttribute("stop-color")).toBe("#ff0000")
    expect(stops?.[1]?.getAttribute("stop-color")).toBe("#0000ff")
  })

  it("a gradient angle is folded into [0, 360) before it reaches the renderer (360° ≡ 0°)", () => {
    const h = mount()
    h.facade.commands.dispatch({
      type: "set-canvas-background",
      background: { kind: "gradient", angle: 360, from: "#a", to: "#b" },
    })
    // The bus normalizes the stored angle…
    const stored = h.facade.store.getSnapshot().document.canvas.background
    expect(stored).toEqual({ kind: "gradient", angle: 0, from: "#a", to: "#b" })
    sync(h)
    // …and the renderer draws the 0° line: (0,300) → (800,300).
    const gradient = h.svgEl.querySelector(
      'linearGradient[id="svg-editor-canvas-bg"]'
    )
    expect(gradient?.getAttribute("x1")).toBe("0")
    expect(gradient?.getAttribute("y1")).toBe("300")
    expect(gradient?.getAttribute("x2")).toBe("800")
    expect(gradient?.getAttribute("y2")).toBe("300")
  })

  it("image background → a page-sized <image> with the fit's preserveAspectRatio; paint rect hides", () => {
    const h = mount()
    h.facade.commands.dispatch({
      type: "set-canvas-background",
      background: {
        kind: "image",
        src: "data:image/png;base64,AAAA",
        fit: "cover",
      },
    })
    sync(h)
    const image = pageEl(h.svgEl).querySelector("image")
    expect(image).not.toBeNull()
    expect(image?.getAttribute("href")).toBe("data:image/png;base64,AAAA")
    expect(image?.getAttribute("preserveAspectRatio")).toBe("xMidYMid slice")
    expect(image?.getAttribute("width")).toBe("800")
    expect(image?.getAttribute("height")).toBe("600")
    expect(image?.hasAttribute("display")).toBe(false) // visible
    // The color/gradient paint rect hides while the image shows.
    expect(pageRects(h.svgEl)[1]?.getAttribute("display")).toBe("none")
  })

  it("image fits map to the SVG-native preserveAspectRatio values", () => {
    const h = mount()
    const par = (fit: "cover" | "contain" | "stretch"): string => {
      h.facade.commands.dispatch({
        type: "set-canvas-background",
        background: { kind: "image", src: "x", fit },
      })
      sync(h)
      return pageEl(h.svgEl).querySelector("image")?.getAttribute(
        "preserveAspectRatio"
      ) ?? ""
    }
    expect(par("cover")).toBe("xMidYMid slice")
    expect(par("contain")).toBe("xMidYMid meet")
    expect(par("stretch")).toBe("none")
  })

  it("switching kind swaps the visible paint layer (color → image → none)", () => {
    const h = mount()
    const image = () => pageEl(h.svgEl).querySelector("image")
    h.facade.commands.dispatch({
      type: "set-canvas-background",
      background: { kind: "color", color: "#123456" },
    })
    sync(h)
    expect(pageRects(h.svgEl)[1]?.getAttribute("display")).toBe(null) // paint shown
    expect(image()?.getAttribute("display")).toBe("none") // image hidden
    h.facade.commands.dispatch({
      type: "set-canvas-background",
      background: { kind: "image", src: "data:,x", fit: "contain" },
    })
    sync(h)
    expect(image()?.getAttribute("display")).toBe(null) // image shown
    expect(pageRects(h.svgEl)[1]?.getAttribute("display")).toBe("none") // paint hidden
    h.facade.commands.dispatch({
      type: "set-canvas-background",
      background: null,
    })
    sync(h)
    expect(image()?.getAttribute("display")).toBe("none")
    expect(pageRects(h.svgEl)[1]?.getAttribute("display")).toBe("none")
  })

  it("checkerboard toggle swaps the base fill to the pattern; tile stays 8 screen px", () => {
    const h = mount()
    sync(h)
    const checker = h.svgEl.querySelector('pattern[id="svg-editor-checkerboard"]')
    expect(checker).not.toBeNull()
    expect(checker?.getAttribute("patternUnits")).toBe("userSpaceOnUse")
    expect(checker?.getAttribute("width")).toBe("8")
    expect(checker?.getAttribute("height")).toBe("8")

    h.facade.commands.setView({ showCheckerboard: true })
    sync(h)
    expect(pageRects(h.svgEl)[0]?.getAttribute("fill")).toBe(
      "url(#svg-editor-checkerboard)"
    )

    // Zoom doubles the screen-constant tile's user size halving: 8 screen px
    // at zoom 2 = 4 user units.
    h.facade.commands.setView({ zoom: 2 })
    sync(h)
    expect(checker?.getAttribute("width")).toBe("4")
    expect(pageRects(h.svgEl)[2]?.getAttribute("stroke-width")).toBe("0.5")
  })

  it("page rects follow the canvas size", () => {
    const h = mount()
    h.facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    sync(h)
    const [base, , border] = pageRects(h.svgEl)
    expect(base?.getAttribute("width")).toBe("640")
    expect(base?.getAttribute("height")).toBe("480")
    expect(border?.getAttribute("width")).toBe("640")
  })

  it("destroy() removes the page group", () => {
    const h = mount()
    sync(h)
    h.renderer.destroy()
    expect(h.svgEl.querySelector("[data-editor-page]")).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// 5. Overlay chrome: selection handles, guides, marquee, draft (§2.1.3)
// ---------------------------------------------------------------------------

describe("renderer: overlay chrome", () => {
  it("selection → outline + 8 square handles + rotate stem/circle", () => {
    const h = mount()
    addShape(h, rect({ id: "r1", x: 50, y: 50, width: 100, height: 100 }))
    h.facade.commands.select(["r1"])
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), null)
    const overlay = overlayEl(h.svgEl)
    // 1 outline + 8 squares + 1 stem line + 1 circle = 11 children.
    expect(overlay.childElementCount).toBe(11)
    // Outline = the union world box.
    const outline = overlay.querySelector("rect")
    expect(outline?.getAttribute("x")).toBe("50")
    expect(outline?.getAttribute("y")).toBe("50")
    expect(outline?.getAttribute("width")).toBe("100")
    expect(outline?.getAttribute("height")).toBe("100")
    expect(outline?.getAttribute("stroke")).toBe("#2563eb")
    expect(outline?.getAttribute("stroke-dasharray")).toBe("4 4") // DASH_UNIT
    // nw handle: HANDLE_HIT_RADIUS square centred on the box corner.
    const nw = overlay.querySelectorAll("rect")[1]
    expect(nw?.getAttribute("width")).toBe(String(HANDLE_HIT_RADIUS)) // 8
    expect(nw?.getAttribute("x")).toBe(String(50 - HANDLE_HIT_RADIUS / 2))
    // Rotate handle: circle above the top edge, stem connects them.
    const circle = overlay.querySelector("circle")
    expect(circle?.getAttribute("cx")).toBe("100") // box centre x
    expect(circle?.getAttribute("cy")).toBe(
      String(50 - ROTATE_HANDLE_OFFSET) // 26
    )
    expect(circle?.getAttribute("r")).toBe(String(HANDLE_HIT_RADIUS / 2))
    const stem = overlay.querySelector("line")
    expect(stem?.getAttribute("x1")).toBe("100")
    expect(stem?.getAttribute("y1")).toBe("50")
    expect(stem?.getAttribute("y2")).toBe(String(50 - ROTATE_HANDLE_OFFSET))
  })

  it("a rotated selection orbits the rotate handle with the object (TODO 6.14b)", () => {
    const h = mount()
    // rect 50,50 → 150,150 rotated 90° about its center (100, 100): the AABB
    // is unchanged ({50,50,100,100} — the square maps onto itself), but the
    // rotate handle orbits from above the top edge to the RIGHT of center:
    // center + (height/2 + offset) = 100 + 74 along the rotated up.
    addShape(h, rect({ id: "r1", transform: rotationAround(100, 100, 90) }))
    h.facade.commands.select(["r1"])
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), null)
    const overlay = overlayEl(h.svgEl)
    const circle = overlay.querySelector("circle")
    expect(circle?.getAttribute("cx")).toBe("174")
    expect(circle?.getAttribute("cy")).toBe("100")
    // Stem: from the box's RIGHT edge (the rotated up-direction exits there)
    // out to the handle — the pre-6.14b top-edge stem degenerates at 0°.
    const stem = overlay.querySelector("line")
    expect(stem?.getAttribute("x1")).toBe("150")
    expect(stem?.getAttribute("y1")).toBe("100")
    expect(stem?.getAttribute("x2")).toBe("174")
    expect(stem?.getAttribute("y2")).toBe("100")
    // The 8 resize handles stay on the axis-aligned box (outline unchanged).
    const outline = overlay.querySelector("rect")
    expect(outline?.getAttribute("x")).toBe("50")
    expect(outline?.getAttribute("width")).toBe("100")
  })

  it("chrome scales 1/zoom — screen-constant at any zoom (§3.3 convention)", () => {
    const h = mount()
    addShape(h, rect({ id: "r1", x: 50, y: 50, width: 100, height: 100 }))
    h.facade.commands.select(["r1"])
    h.facade.commands.setView({ zoom: 2 })
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), null)
    const overlay = overlayEl(h.svgEl)
    const outline = overlay.querySelector("rect")
    expect(outline?.getAttribute("stroke-width")).toBe("0.5")
    expect(outline?.getAttribute("stroke-dasharray")).toBe("2 2")
    const nw = overlay.querySelectorAll("rect")[1]
    expect(nw?.getAttribute("width")).toBe("4") // 8/2
    const circle = overlay.querySelector("circle")
    expect(circle?.getAttribute("r")).toBe("2") // 8/2/2
    expect(circle?.getAttribute("cy")).toBe(
      String(50 - ROTATE_HANDLE_OFFSET / 2) // offset also scales: 38
    )
  })

  it("snap guides span the CURRENT viewBox extent (visible at any pan/zoom)", () => {
    const h = mount()
    h.facade.commands.setView({ panX: 10, panY: 20, zoom: 2 })
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), {
      snapGuides: [
        { axis: "x", pos: 100, targetId: "canvas" },
        { axis: "y", pos: 200, targetId: "canvas" },
      ],
    })
    const lines = overlayEl(h.svgEl).querySelectorAll("line")
    expect(lines.length).toBe(2)
    // x-guide → vertical at pos=100, spanning panY .. panY + h/zoom.
    expect(lines[0]?.getAttribute("x1")).toBe("100")
    expect(lines[0]?.getAttribute("x2")).toBe("100")
    expect(lines[0]?.getAttribute("y1")).toBe("20")
    expect(lines[0]?.getAttribute("y2")).toBe(String(20 + 600 / 2)) // 320
    // y-guide → horizontal at pos=200, spanning panX .. panX + w/zoom.
    expect(lines[1]?.getAttribute("y1")).toBe("200")
    expect(lines[1]?.getAttribute("y2")).toBe("200")
    expect(lines[1]?.getAttribute("x1")).toBe("10")
    expect(lines[1]?.getAttribute("x2")).toBe(String(10 + 800 / 2)) // 410
    expect(lines[0]?.getAttribute("stroke")).toBe("#f43f5e")
  })

  it("marquee renders the rubber-band rect from the overlay world box", () => {
    const h = mount()
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), {
      marquee: { x: 10, y: 20, width: 100, height: 50 },
    })
    const rect = overlayEl(h.svgEl).querySelector("rect")
    expect(rect?.getAttribute("x")).toBe("10")
    expect(rect?.getAttribute("y")).toBe("20")
    expect(rect?.getAttribute("width")).toBe("100")
    expect(rect?.getAttribute("height")).toBe("50")
    expect(rect?.getAttribute("stroke")).toBe("#2563eb")
  })

  it("draft shape renders in the overlay and clears on the next sync", () => {
    const h = mount()
    const draft = rect({ id: "draft1" })
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), { draftShape: draft })
    const draftEl = overlayEl(h.svgEl).querySelector('[data-id="draft1"]')
    expect(draftEl).not.toBeNull()
    expect(draftEl?.getAttribute("width")).toBe("100")
    // Overlay cleared → draft gone (the commit path moves it to shapes).
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), null)
    expect(overlayEl(h.svgEl).childElementCount).toBe(0)
  })

  it("no selection + no overlay → empty overlay group", () => {
    const h = mount()
    h.renderer.syncOverlay(h.facade.store.getSnapshot(), null)
    expect(overlayEl(h.svgEl).childElementCount).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// 6. Ban-list static proof (§1.3 consequence 1 / §3.7)
// ---------------------------------------------------------------------------

/**
 * Every banned svg.js API form (positional sugar, bbox defaults, bbox(),
 * geometry getters, dmove/screenCTM family). The behavioural layer above is
 * the by-construction proof (jsdom would throw); this scan catches a ban
 * even if a future environment grew the missing layout APIs.
 */
const BANNED_TOKENS = [
  ".move(",
  ".center(",
  ".dmove(",
  ".bbox(",
  ".screenCTM(",
  ".getBBox",
  ".getScreenCTM",
  ".rotate(",
  ".scale(",
  ".translate(",
  ".flip(",
  ".skew(",
  ".x(",
  ".y(",
  ".width(",
  ".height(",
  ".cx(",
  ".cy(",
  ".dx(",
  ".dy(",
  ".ax(",
  ".ay(",
]

/**
 * This test file's directory, for the static scans below.
 *
 * Landmine (recorded in the S6 report): NEVER write `new URL(x, import.meta.url)`
 * in app source under this repo's vite pipeline — vite's asset-URL transform
 * rewrites that EXPRESSION into a dev-server http:// URL (the raw
 * import.meta.url stays a correct file:// string, which is what makes the
 * rewrite so confusing to spot; Node's fs then rejects the http URL with
 * "The URL must be of scheme file"). fileURLToPath takes the string directly
 * and is untouched by the transform; the cwd fallback covers a hypothetical
 * non-file scheme (vitest always runs with cwd = apps/web via the package's
 * own test script).
 */
function testDir(): string {
  const meta = import.meta.url
  if (meta.startsWith("file:")) {
    return dirname(fileURLToPath(meta))
  }
  return resolve(process.cwd(), "src/page-components/erp/svg-editor")
}

describe("renderer: ban-list static scan", () => {
  it("renderer.ts source contains no banned API token", () => {
    const source = readFileSync(resolve(testDir(), "renderer.ts"), "utf8")
    for (const token of BANNED_TOKENS) {
      expect(source.includes(token), `banned token present: ${token}`).toBe(
        false
      )
    }
  })

  it("sanity: the allowed attribute-level APIs ARE present (scan not vacuous)", () => {
    const source = readFileSync(resolve(testDir(), "renderer.ts"), "utf8")
    for (const token of [".attr(", ".matrix(", ".plot(", ".untransform("]) {
      expect(source.includes(token), `allowed token missing: ${token}`).toBe(
        true
      )
    }
  })

  it("renderer.ts is the ONLY @svgdotjs/svg.js consumer in app source (§3.7)", () => {
    // Match IMPORT STATEMENTS, not prose — SvgCanvas.tsx legitimately
    // MENTIONS the package in a comment ("never imports …"). The three
    // forms cover ESM from/import + CJS require.
    const consumerRe =
      /from\s+["']@svgdotjs\/svg\.js["']|import\s+["']@svgdotjs\/svg\.js["']|require\(\s*["']@svgdotjs\/svg\.js["']\s*\)/
    const dir = testDir()
    const files = readdirSync(dir).filter(
      (f) => /\.(ts|tsx)$/.test(f) && !f.includes(".test.")
    )
    const consumers = files.filter((f) =>
      consumerRe.test(readFileSync(resolve(dir, f), "utf8"))
    )
    expect(consumers).toEqual(["renderer.ts"])
  })
})
