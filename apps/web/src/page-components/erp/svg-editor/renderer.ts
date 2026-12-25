// renderer.ts — the SVG.js render driver: the ONLY @svgdotjs/svg.js consumer
// in the app (step 6.8, stage S6; design: docs/svg-editor-plan.md §3.7).
//
// Contract (§3.7): createRenderer(svgEl) → { sync, syncOverlay, destroy }.
//   sync(state)       — idempotent state → DOM for the page + grid + shapes
//                       groups (the page surface — background/checkerboard —
//                       landed with TODO 6.14a; see syncPage).
//   syncOverlay(state, overlay) — selection handles PLUS the transient
//       gesture chrome (snap guides, marquee rubber-band, in-flight draft)
//       in the overlay <g data-editor-overlay>. The overlay parameter is
//       S3's ToolGestureOverlay verbatim — the S3 handoff records that the
//       §3.7 sketch's overlay parameter "grows these exact fields".
//   destroy()         — removes every renderer-owned node (idempotent).
//
// Ownership split (§3.7, load-bearing): React owns the <svg> ELEMENT and its
// attributes (width/height/viewBox — SvgCanvas renders them through the
// bridge); the renderer owns CHILDREN only. The DOM never owns state: every
// write is derived from a plain-TS snapshot, and sync is idempotent
// (§1.2 lesson 2 — render purity).
//
// BAN-LIST (§1.3 consequence 1 / §3.7) — attribute-level writes ONLY:
//   allowed: attr(), plot(), matrix()/untransform(), the element factories,
//            on(), data(), remove()/clear() (+ the container add/defs/group
//            family the factories need).
//   banned:  positional sugar (move / center / dx / dy — they bake base
//            attributes instead of composing matrices), bbox defaults (rotate
//            without an explicit center), bbox(), the pointed.js geometry
//            getters (x/y/width/height — bbox-dependent), and the
//            dmove/screenCTM geometry family.
// WHY: the banned APIs are layout-bound — jsdom has no getBBox (the §1.3
// battery's two recorded failures), so any use of them would throw headless:
// the jsdom suite is the by-construction ban-list proof, and renderer.test.ts
// adds a static token scan on top. All geometry math lives in the pure core
// (§3.3); this file only converts model data into attributes.
//
// Recorded S6 judgments (operator asleep — best judgment, undoable; all in
// the commit bodies):
//   - numbers rounded to 3 decimals; identity transform and opacity 1 OMIT
//     the attribute — the serializer's output discipline (§4.1/§2.1.6)
//     mirrored in the live DOM so canvas and download never disagree.
//   - chrome geometry scales by 1/zoom (screen-constant handles, guides,
//     marquee, grid stroke) — the §3.3 caller-scales convention. The select
//     tool hit-tests with the SAME constants scaled the same way (S3), so
//     drawn chrome sits exactly under its grab radius.
//   - grid (§2.1.2): one <pattern id="svg-editor-grid"> (plan-literal) in
//     the root <defs> + ONE filled rect — O(1) DOM regardless of canvas size;
//     the showGrid toggle flips `display`, never re-creates.
//   - keyed reconciliation (Map<id, element>, §3.7): DOM order is kept equal
//     to document order with svg.js's indexed add(); gone ids are remove()d.
//     A kind mismatch on a live id is defensively re-created — the bus never
//     changes a shape's kind, but reset()/import paths replace documents.
//   - sync() short-circuits when neither document nor view changed (snapshot
//     references ARE the versions) — pointermove-cadence gestures stay O(1)
//     on irrelevant commits (§8.9/§8.14: measure, act only if janky).

import { SVG } from "@svgdotjs/svg.js"
import type {
  Defs,
  Ellipse,
  G,
  Gradient,
  Line,
  Path,
  Pattern,
  Polygon,
  Polyline,
  Rect,
  Image as SvgImage,
  Stop,
} from "@svgdotjs/svg.js"
import {
  boxEdgePoint,
  handlePositions,
  selectionWorldBox,
  gizmoRotationDeg,
  HANDLE_HIT_RADIUS,
  ROTATE_HANDLE_OFFSET,
  DEFAULT_GRID_SIZE,
  canvasGradientLine,
  IMAGE_FIT_PRESERVE_ASPECT_RATIO,
} from "@bluevoid/svg-editor"
import type {
  EditorDocument,
  EditorState,
  EditorViewState,
  Matrix6,
  Shape,
  ToolGestureOverlay,
} from "@bluevoid/svg-editor"

// ---------------------------------------------------------------------------
// Chrome constants (hard-coded; user-facing literals are grouped at the top
// of component files per the §5.3 convention — these are paint constants)
// ---------------------------------------------------------------------------

/** The plan-literal grid pattern id (§2.1.2). One editor instance per page in v1. */
const GRID_PATTERN_ID = "svg-editor-grid"
/**
 * Checkerboard transparency pattern (TODO 6.14a). Tile colors MATCH the app's
 * own `public/assets/checkerboard.svg` (#eee base, #ddd squares) so the
 * canvas checkerboard and the picker's preview strip read as one family.
 * The tile is SCREEN-constant (synced against zoom like the grid stroke):
 * 8 px at any zoom, the image-editor convention.
 */
const CHECKER_PATTERN_ID = "svg-editor-checkerboard"
const CHECKER_TILE = 8
const CHECKER_BASE = "#eeeeee"
const CHECKER_SQUARE = "#dddddd"
/**
 * Canvas-background gradient id (TODO 6.14f). One linearGradient lives in
 * the root <defs> for the editor's lifetime; syncPage updates its geometry +
 * stop colors when the background is a gradient, and the page paint rect
 * references it via url(#…). Mirrors the serializer's export id so the live
 * canvas and the download name the paint the same way (recorded).
 */
const BG_GRADIENT_ID = "svg-editor-canvas-bg"
/** Page surface with no checkerboard and no background paint: white paper —
 *  the pre-6.14a canvas look, kept as the default. */
const PAGE_BASE_FILL = "#ffffff"
/** Page edge line (the old svg ring-1 ring-zinc-300, moved onto the page). */
const PAGE_BORDER = "#d4d4d8"
/** Selection box / handles / marquee accent (recorded: blue-600 family). */
const SELECTION_STROKE = "#2563eb"
/** Handle fill — white squares/circles read on any canvas paint. */
const SELECTION_FILL = "#ffffff"
/** Snap-guide accent (recorded: rose-500 — distinct from the selection blue). */
const GUIDE_STROKE = "#f43f5e"
/** Grid line paint on a white canvas (recorded: gray-300). */
const GRID_STROKE = "#d1d5db"
/** Marquee rubber-band tint. */
const MARQUEE_FILL = "rgba(37, 99, 235, 0.08)"
/** Dashed-chrome dash unit (screen px at zoom 1, scaled by 1/zoom). */
const DASH_UNIT = 4

/** Decimal places — mirrors the serializer's single normalization (§4.1). */
const DECIMAL_PLACES = 3
const SCALE = 10 ** DECIMAL_PLACES

/**
 * Round to 3 decimals (String(-0) === "0" — no negative zeros, §4.1).
 * Exported: SvgCanvas assembles its viewBox string with the SAME rounding
 * (one formatting discipline across canvas + overlay + download).
 */
export function round3(value: number): number {
  return Math.round(value * SCALE) / SCALE
}

/** The six matrix components rounded for attribute writes. */
function roundMatrix(matrix: Matrix6): number[] {
  return [
    round3(matrix[0]),
    round3(matrix[1]),
    round3(matrix[2]),
    round3(matrix[3]),
    round3(matrix[4]),
    round3(matrix[5]),
  ]
}

/**
 * The transform to write, or null when the matrix IS the identity — the
 * identity check runs on the ROUNDED components, the serializer's exact
 * discipline (§4.1: near-identity residues like rotate(360)'s sin epsilon
 * omit too). null → untransform() (clean output, no residue attribute).
 */
function transformFor(matrix: Matrix6): number[] | null {
  const rounded = roundMatrix(matrix)
  const isIdentity =
    rounded[0] === 1 &&
    rounded[1] === 0 &&
    rounded[2] === 0 &&
    rounded[3] === 1 &&
    rounded[4] === 0 &&
    rounded[5] === 0
  return isIdentity ? null : rounded
}

/** Opacity attribute value — omitted (null → attribute removed) at 1 (§2.1.6). */
function opacityAttr(value: number): number | null {
  const rounded = round3(value)
  return rounded === 1 ? null : rounded
}

/** Model points → svg.js plot() pairs, rounded like everything else. */
function plotPoints(
  points: readonly (readonly [number, number])[]
): [number, number][] {
  return points.map((p) => [round3(p[0]), round3(p[1])])
}

// ---------------------------------------------------------------------------
// The renderer
// ---------------------------------------------------------------------------

/** Any of the six shape element classes (all extend svg.js Element). */
type SvgShapeElement = Rect | Ellipse | Line | Path | Polyline | Polygon

export interface SvgEditorRenderer {
  /** Idempotent: state → grid + shapes DOM (§3.7). Safe to call per commit. */
  sync: (state: EditorState) => void
  /**
   * Selection handles + transient gesture chrome in the overlay group.
   * `overlay: null` clears the chrome (handles still follow the selection).
   */
  syncOverlay: (state: EditorState, overlay: ToolGestureOverlay | null) => void
  /** Remove every renderer-owned node; idempotent. */
  destroy: () => void
}

export function createRenderer(svgEl: SVGSVGElement): SvgEditorRenderer {
  // Adopt the React-owned <svg> node (adopter: returns/creates the instance
  // for the existing node — §1.3). svg.js writes xmlns/version/xlink extras
  // onto the root in its Svg ctor — recorded (§1.3/§4.1): harmless on the
  // live element, and the download never uses outerHTML.
  const svg = SVG(svgEl)

  // The PAGE group sits FIRST (bottom-most): the document surface the
  // shapes live on (TODO 6.14a) — base paint (white paper or the
  // checkerboard), the background color on top of it, and the page edge.
  // React-owned <svg> attributes no longer carry the surface (the element
  // fills the viewport now); the page rect does.
  const pageGroup: G = svg.group().attr("data-editor-page", "")
  const gridGroup: G = svg.group().attr("data-editor-grid", "")
  const shapesGroup: G = svg.group().attr("data-editor-shapes", "")
  const overlayGroup: G = svg.group().attr("data-editor-overlay", "")

  // The grid pattern lives in the root <defs> (svg.js's defs() seam — defs
  // content is never rendered, placement is immaterial; recorded). Track
  // whether WE created it so destroy() never removes a pre-existing <defs>.
  const hadDefs = svgEl.querySelector("defs") !== null
  const defs: Defs = svg.defs()
  const pattern: Pattern = defs.pattern(DEFAULT_GRID_SIZE, DEFAULT_GRID_SIZE)
  pattern.attr("id", GRID_PATTERN_ID).attr("patternUnits", "userSpaceOnUse")
  // One path line per tile (top + left edges) — the pattern tiles in the
  // renderer, O(1) DOM regardless of canvas size (§2.1.2).
  const gridPath = pattern.path("")
  gridPath.attr("fill", "none").attr("stroke", GRID_STROKE)
  // The single filled rect covering the canvas (§2.1.2).
  const gridRect = gridGroup.rect(0, 0)
  gridRect.attr({ x: 0, y: 0, fill: `url(#${GRID_PATTERN_ID})` })

  // The checkerboard pattern (TODO 6.14a) — same defs home and same
  // O(1) tiling story as the grid: one tile, three rects, geometry synced
  // against zoom so the squares stay 8 screen px.
  const checkerPattern: Pattern = defs.pattern(CHECKER_TILE, CHECKER_TILE)
  checkerPattern.attr("id", CHECKER_PATTERN_ID).attr(
    "patternUnits",
    "userSpaceOnUse"
  )
  const checkerBaseRect = checkerPattern.rect(CHECKER_TILE, CHECKER_TILE)
  checkerBaseRect.attr("fill", CHECKER_BASE)
  const checkerSq1 = checkerPattern.rect(CHECKER_TILE / 2, CHECKER_TILE / 2)
  checkerSq1.attr("fill", CHECKER_SQUARE)
  const checkerSq2 = checkerPattern.rect(CHECKER_TILE / 2, CHECKER_TILE / 2)
  checkerSq2.attr("fill", CHECKER_SQUARE)

  // The canvas-background gradient (TODO 6.14f) — one linearGradient in the
  // same root <defs> as the grid/checker patterns (defs content is never
  // rendered; placement is immaterial). Created once; syncPage writes its
  // geometry + stop colors when the background is a gradient. The stops keep
  // references so the update is attribute-only (ban-list).
  const bgGradient: Gradient = defs.gradient("linear")
  bgGradient
    .attr("id", BG_GRADIENT_ID)
    .attr("gradientUnits", "userSpaceOnUse")
  const bgStop0: Stop = bgGradient.stop(0, "#000000")
  const bgStop1: Stop = bgGradient.stop(1, "#ffffff")

  // The page surface: base paint (white/checker), the background paint over
  // it (color/gradient rect OR an image element — one visible at a time), and
  // the page edge last.
  const pageBaseRect = pageGroup.rect(0, 0)
  const pagePaintRect = pageGroup.rect(0, 0)
  const pageImageEl: SvgImage = pageGroup.image()
  const pageBorderRect = pageGroup.rect(0, 0)
  pageBorderRect.attr("fill", "none").attr("stroke", PAGE_BORDER)

  const shapeEls = new Map<string, SvgShapeElement>()

  let lastDoc: EditorDocument | undefined
  let lastView: EditorViewState | undefined
  let destroyed = false

  // -- shapes ---------------------------------------------------------------

  function createShapeEl(shape: Shape, parent: G): SvgShapeElement {
    let el: SvgShapeElement
    switch (shape.kind) {
      case "rect":
        el = parent.rect(0, 0)
        break
      case "ellipse":
        el = parent.ellipse(0, 0)
        break
      case "line":
        el = parent.line(0, 0, 0, 0)
        break
      case "path":
        el = parent.path("")
        break
      case "polyline":
        el = parent.polyline([])
        break
      case "polygon":
        el = parent.polygon([])
        break
    }
    el.attr("data-id", shape.id)
    return el
  }

  /**
   * One shape → attribute writes (the serializer's discipline, §4.1 mirrored:
   * 3-decimal rounding, none for null paints, opacity omitted at 1, identity
   * transform untransformed). Geometry per kind is BASE ATTRIBUTES + the
   * matrix attribute — the §3.3 SVG-native split, attribute-only (ban-list).
   */
  function applyShape(el: SvgShapeElement, shape: Shape): void {
    switch (shape.kind) {
      case "rect":
        el.attr({
          x: round3(shape.x),
          y: round3(shape.y),
          width: round3(shape.width),
          height: round3(shape.height),
        })
        break
      case "ellipse":
        el.attr({
          cx: round3(shape.cx),
          cy: round3(shape.cy),
          rx: round3(shape.rx),
          ry: round3(shape.ry),
        })
        break
      case "line":
        el.attr({
          x1: round3(shape.x1),
          y1: round3(shape.y1),
          x2: round3(shape.x2),
          y2: round3(shape.y2),
        })
        break
      case "path":
        // `d` VERBATIM (§2.1.8) — the renderer never normalizes it either.
        el.attr({ d: shape.d, "fill-rule": shape.fillRule })
        break
      case "polyline":
      case "polygon":
        // plot() is attribute-level (writes `points`) — inside the ban-list.
        ;(el as Polyline).plot(plotPoints(shape.points))
        break
    }

    el.attr("fill", shape.style.fill ?? "none")
    el.attr("stroke", shape.style.stroke ?? "none")
    el.attr("stroke-width", round3(shape.style.strokeWidth))
    el.attr("fill-opacity", opacityAttr(shape.style.fillOpacity))
    el.attr("stroke-opacity", opacityAttr(shape.style.strokeOpacity))

    const transform = transformFor(shape.transform)
    if (transform === null) {
      el.untransform()
    } else {
      // matrix(number[]) writes transform="matrix(a,b,c,d,e,f)" (probed §1.3)
      // — component order identical to the core's Matrix6.
      el.matrix(transform)
    }
  }

  function syncShapes(doc: EditorDocument): void {
    const shapes = doc.shapes
    const seen = new Set<string>()
    for (let i = 0; i < shapes.length; i += 1) {
      const shape = shapes[i]
      if (shape === undefined) continue
      let el = shapeEls.get(shape.id)
      if (el === undefined) {
        el = createShapeEl(shape, shapesGroup)
        shapeEls.set(shape.id, el)
      } else if (el.node.nodeName !== shape.kind) {
        // Defensive: the bus never changes a kind, but a reset()/import can
        // swap the document under a live id — re-create rather than mutate.
        el.remove()
        shapeEls.delete(shape.id)
        el = createShapeEl(shape, shapesGroup)
        shapeEls.set(shape.id, el)
      }
      applyShape(el, shape)
      // Indexed add: no-op when the element already sits at position i
      // (svg.js checks childNodes[i]); moves only when order actually
      // changed — document order IS z-order (§2.1.5).
      shapesGroup.add(el, i)
      seen.add(shape.id)
    }
    for (const [id, el] of [...shapeEls]) {
      if (!seen.has(id)) {
        el.remove()
        shapeEls.delete(id)
      }
    }
  }

  // -- grid -------------------------------------------------------------------

  function syncGrid(state: EditorState): void {
    const { canvas } = state.document
    const { gridSize, showGrid, zoom } = state.view
    pattern.attr({ width: round3(gridSize), height: round3(gridSize) })
    gridPath.attr({
      d: `M ${round3(gridSize)} 0 H 0 V ${round3(gridSize)}`,
      // Screen-constant line weight (§3.3 caller-scales convention).
      "stroke-width": round3(1 / zoom),
    })
    gridRect.attr({
      width: round3(canvas.width),
      height: round3(canvas.height),
    })
    // The toggle flips `display` — never re-creates (§2.1.2). null REMOVES
    // the attribute (svg.js attr(name, null) → removeAttribute).
    gridGroup.attr("display", showGrid ? null : "none")
  }

  // -- page surface (TODO 6.14a) ------------------------------------------------

  /**
   * The document surface: base paint (checkerboard when the view asks for
   * it, white paper otherwise), the canvas background over it (TODO 6.14f —
   * a color, a gradient, or an image; alpha in a color/gradient blends with
   * the base — image-editor semantics), and the page edge. Depends on BOTH
   * slices like the grid: canvas size + background (document) and
   * showCheckerboard + zoom-scaled tile/stroke (view).
   */
  function syncPage(state: EditorState): void {
    const { canvas } = state.document
    const { showCheckerboard, zoom } = state.view
    // Screen-constant checker tile: 8 screen px = 8/zoom user units.
    const tile = CHECKER_TILE / zoom
    const half = tile / 2
    checkerPattern.attr({ width: round3(tile), height: round3(tile) })
    checkerBaseRect.attr({ width: round3(tile), height: round3(tile) })
    checkerSq1.attr({ width: round3(half), height: round3(half) })
    checkerSq2.attr({
      x: round3(half),
      y: round3(half),
      width: round3(half),
      height: round3(half),
    })

    const w = round3(canvas.width)
    const h = round3(canvas.height)
    pageBaseRect.attr({
      x: 0,
      y: 0,
      width: w,
      height: h,
      fill: showCheckerboard ? `url(#${CHECKER_PATTERN_ID})` : PAGE_BASE_FILL,
    })
    // The background paint (TODO 6.14f union): AT MOST ONE paint layer is
    // visible — the paint rect (color/gradient) or the image element; both
    // hidden for no-fill. Absent and null are the same state (model.ts) — one
    // comparison site.
    const background = canvas.background ?? null
    if (background === null) {
      pagePaintRect.attr("display", "none")
      pageImageEl.attr("display", "none")
    } else if (background.kind === "image") {
      // A dedicated <image> sized to the page; preserveAspectRatio gives
      // cover/contain/stretch (the model's fit maps to it). Viewport clipping
      // keeps the paint inside the page bounds (verified in the browser).
      pageImageEl.attr({
        x: 0,
        y: 0,
        width: w,
        height: h,
        href: background.src,
        preserveAspectRatio:
          IMAGE_FIT_PRESERVE_ASPECT_RATIO[background.fit],
      })
      pageImageEl.attr("display", null)
      pagePaintRect.attr("display", "none")
    } else {
      pageImageEl.attr("display", "none")
      if (background.kind === "color") {
        pagePaintRect.attr("fill", background.color)
      } else {
        // Gradient: sync the shared linearGradient's geometry + stops, then
        // reference it. The angle→line math is shared with the serializer
        // (canvasGradientLine — one authority, so canvas and download agree).
        const line = canvasGradientLine(
          canvas.width,
          canvas.height,
          background.angle,
        )
        bgGradient.attr({
          x1: round3(line.x1),
          y1: round3(line.y1),
          x2: round3(line.x2),
          y2: round3(line.y2),
        })
        bgStop0.attr("stop-color", background.from)
        bgStop1.attr("stop-color", background.to)
        pagePaintRect.attr("fill", `url(#${BG_GRADIENT_ID})`)
      }
      pagePaintRect.attr({ x: 0, y: 0, width: w, height: h })
      pagePaintRect.attr("display", null)
    }
    pageBorderRect.attr({
      x: 0,
      y: 0,
      width: w,
      height: h,
      "stroke-width": round3(1 / zoom),
    })
  }

  // -- overlay ----------------------------------------------------------------

  /** Chrome scale: 1 screen px = 1/zoom user units (§3.3 convention). */
  function syncOverlay(state: EditorState, overlay: ToolGestureOverlay | null) {
    if (destroyed) return
    overlayGroup.clear()
    const { view } = state
    const u = 1 / view.zoom
    const strokeWidth = round3(u)
    const dash = `${round3(DASH_UNIT * u)} ${round3(DASH_UNIT * u)}`

    // In-flight draft (S3 handoff: the overlay draws draftShape).
    if (overlay?.draftShape !== undefined) {
      const el = createShapeEl(overlay.draftShape, overlayGroup)
      applyShape(el, overlay.draftShape)
    }

    // Marquee rubber-band (§2.1.3).
    if (overlay?.marquee !== undefined) {
      const m = overlay.marquee
      overlayGroup.rect(round3(m.width), round3(m.height)).attr({
        x: round3(m.x),
        y: round3(m.y),
        fill: MARQUEE_FILL,
        stroke: SELECTION_STROKE,
        "stroke-width": strokeWidth,
        "stroke-dasharray": dash,
      })
    }

    // Snap guides (§2.1.2) — one line per axis guide, spanning the CURRENT
    // viewBox extent so they stay visible at any pan/zoom (recorded).
    const viewRight = view.panX + state.document.canvas.width / view.zoom
    const viewBottom = view.panY + state.document.canvas.height / view.zoom
    for (const guide of overlay?.snapGuides ?? []) {
      if (guide.axis === "x") {
        overlayGroup
          .line(
            round3(guide.pos),
            round3(view.panY),
            round3(guide.pos),
            round3(viewBottom)
          )
          .attr({ stroke: GUIDE_STROKE, "stroke-width": strokeWidth })
      } else {
        overlayGroup
          .line(
            round3(view.panX),
            round3(guide.pos),
            round3(viewRight),
            round3(guide.pos)
          )
          .attr({ stroke: GUIDE_STROKE, "stroke-width": strokeWidth })
      }
    }

    // Selection: union-box outline + the 9 handles of the PURE geometry
    // function — the single source shared with the tool's hit-testing
    // (§3.5: handlePositions, no divergence possible).
    const selection = new Set(state.selection)
    const selected = state.document.shapes.filter((s) => selection.has(s.id))
    const box = selectionWorldBox(selected)
    if (box === null) return

    overlayGroup.rect(round3(box.width), round3(box.height)).attr({
      x: round3(box.x),
      y: round3(box.y),
      fill: "none",
      stroke: SELECTION_STROKE,
      "stroke-width": strokeWidth,
      "stroke-dasharray": dash,
    })

    const handleSize = round3(HANDLE_HIT_RADIUS * u)
    // TODO 6.14b: the rotate handle ORBITS the box center with the object's
    // rotation — the gizmo tracks the object. The resize handles stay on
    // the axis-aligned AABB (it anchors move/scale/snap — recorded).
    const rotationDeg = gizmoRotationDeg(selected)
    const handles = handlePositions(box, ROTATE_HANDLE_OFFSET * u, rotationDeg)
    for (const h of handles) {
      if (h.id === "rotate") {
        // Stem: from the box edge along the ROTATED up-direction to the
        // handle — degenerates to the top-edge midpoint at rotation 0 (the
        // pre-6.14b chrome). Up = (0, −1) rotated by the object's angle.
        const rad = (rotationDeg * Math.PI) / 180
        const [edgeX, edgeY] = boxEdgePoint(box, Math.sin(rad), -Math.cos(rad))
        overlayGroup
          .line(round3(edgeX), round3(edgeY), round3(h.x), round3(h.y))
          .attr({ stroke: SELECTION_STROKE, "stroke-width": strokeWidth })
        overlayGroup.circle().attr({
          cx: round3(h.x),
          cy: round3(h.y),
          r: round3((HANDLE_HIT_RADIUS * u) / 2),
          fill: SELECTION_FILL,
          stroke: SELECTION_STROKE,
          "stroke-width": strokeWidth,
        })
      } else {
        overlayGroup.rect(handleSize, handleSize).attr({
          x: round3(h.x - handleSize / 2),
          y: round3(h.y - handleSize / 2),
          fill: SELECTION_FILL,
          stroke: SELECTION_STROKE,
          "stroke-width": strokeWidth,
        })
      }
    }
  }

  // -- public surface -----------------------------------------------------------

  function sync(state: EditorState): void {
    if (destroyed) return
    const docChanged = state.document !== lastDoc
    const viewChanged = state.view !== lastView
    if (!docChanged && !viewChanged) return // O(1) short-circuit (recorded)
    lastDoc = state.document
    lastView = state.view
    // The grid AND the page surface depend on both slices (canvas size +
    // background, gridSize/showGrid/showCheckerboard, zoom-scaled strokes)
    // — refresh when either changed.
    if (docChanged || viewChanged) {
      syncGrid(state)
      syncPage(state)
    }
    if (docChanged) syncShapes(state.document)
  }

  function destroy(): void {
    if (destroyed) return
    destroyed = true
    shapeEls.clear()
    pageGroup.remove()
    gridGroup.remove()
    shapesGroup.remove()
    overlayGroup.remove()
    if (!hadDefs) defs.remove()
  }

  return { sync, syncOverlay, destroy }
}
