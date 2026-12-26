// Document model for the SVG editor (step 6.8, stage S1; design:
// docs/svg-editor-plan.md §3.3 + the P2 scope revision §2.1).
//
// Plain data ONLY — no React, no DOM, no SVG.js, zero runtime deps. The
// model is the single source of truth (§3.2): the render driver in apps/web
// draws from it, the serializer writes it, the command bus mutates it.
//
// Conventions carried from the plan:
//   - Shape geometry lives in BASE ATTRIBUTES plus one affine `Matrix6` per
//     shape (the SVG-native split, §3.3/decision 7) — rotation survives
//     further edits and serializes to `transform="matrix(...)"`.
//   - `document.shapes` order IS the z-order (first = bottom, §2.1.5).
//   - `d` on path shapes is stored VERBATIM — it is the source of truth for
//     path geometry; anything parsed from it is a derived cache (§2.1.8).
//   - Opacity is a separate `Style` field pair (fillOpacity/strokeOpacity),
//     never baked into the color strings (§2.1.6).
//   - View state (zoom/pan/grid/snap) is NOT undoable and NOT persisted
//     (§2.1.1/§2.1.2) — it lives beside the document, never inside it.

/** SVG affine transform, `[a b c d e f]` as in `transform="matrix(...)"`. */
export type Matrix6 = readonly [number, number, number, number, number, number];

/** The identity transform. */
export const IDENTITY_MATRIX: Matrix6 = [1, 0, 0, 1, 0, 0];

// ---------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------

/**
 * Paint of a shape. Colors are CSS color strings or `null` (= SVG `none`).
 * Opacities are separate 0–1 fields (P2 #24, §2.1.6) — the ColorPicker
 * kit's alpha channel binds here, never inside the hex.
 */
export interface Style {
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  /** 0–1, default 1. */
  fillOpacity: number;
  /** 0–1, default 1. */
  strokeOpacity: number;
}

/**
 * The default paint — the SVG specification's initial presentation values
 * (fill: black, stroke: none, stroke-width: 1, both opacities 1). Recorded
 * judgment for S1 (the plan fixes the opacity defaults but not the paint
 * defaults): mapping "no attribute" to the SVG spec initial values keeps
 * exported files honest — an unstyled shape looks the same in every viewer.
 */
export const DEFAULT_STYLE: Style = {
  fill: "#000000",
  stroke: null,
  strokeWidth: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
};

/** A fresh default paint (never share the constant — immutability by convention). */
export function createDefaultStyle(): Style {
  return { ...DEFAULT_STYLE };
}

// ---------------------------------------------------------------------------
// Shapes — the six v1 kinds (discriminated union; new kinds are additive, §3.3)
// ---------------------------------------------------------------------------

/** Fields every shape carries. Ids are session-local ("s1", "s2", …, §4.2). */
export interface ShapeBase {
  id: string;
  style: Style;
  /** Base geometry × transform = world placement. */
  transform: Matrix6;
}

export interface RectShape extends ShapeBase {
  kind: "rect";
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EllipseShape extends ShapeBase {
  kind: "ellipse";
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface LineShape extends ShapeBase {
  kind: "line";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * `d` is the VERBATIM source string (§2.1.8 boundary) — the pipeline never
 * normalizes it; vertex/node editing is deferred with a named seam.
 */
export interface PathShape extends ShapeBase {
  kind: "path";
  d: string;
  fillRule: "nonzero" | "evenodd";
}

export interface PolylineShape extends ShapeBase {
  kind: "polyline";
  points: readonly (readonly [number, number])[];
}

export interface PolygonShape extends ShapeBase {
  kind: "polygon";
  points: readonly (readonly [number, number])[];
}

/** The v1 shape union — P2 #28 added path/polyline/polygon (§2.1.8). */
export type Shape =
  | RectShape
  | EllipseShape
  | LineShape
  | PathShape
  | PolylineShape
  | PolygonShape;

export type ShapeKind = Shape["kind"];

/**
 * The geometry patch accepted by `update-shape-geometry` (§2.1.7 numeric
 * fields + the creation tools): any geometry field of any kind, all
 * optional. The reducer applies only keys the target shape already carries,
 * so a kind-confused patch can never inject foreign fields.
 *
 * (Plan-doc correction, recorded in the S1 commit: §3.6 sketches this as
 * `Partial<RectShape | EllipseShape | …>` — `Partial` of a union collapses
 * to the members' COMMON keys, which would admit nothing useful. This
 * intersection-of-picks is the intended shape.)
 */
export type ShapeGeometryPatch = Partial<
  Pick<RectShape, "x" | "y" | "width" | "height"> &
    Pick<EllipseShape, "cx" | "cy" | "rx" | "ry"> &
    Pick<LineShape, "x1" | "y1" | "x2" | "y2"> &
    Pick<PathShape, "d" | "fillRule"> &
    Pick<PolylineShape, "points"> &
    Pick<PolygonShape, "points">
>;

/**
 * Session-local shape id factory — "s1", "s2", … per editor instance
 * (§4.2: ids are assigned fresh per import/draw and are collision-free
 * within a document; they never leave the session).
 */
export function createShapeIdFactory(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `s${next}`;
  };
}

// ---------------------------------------------------------------------------
// Canvas background paint (TODO 6.14f — discriminated union)
// ---------------------------------------------------------------------------
//
// S5 (6.14a) stored the background as a plain CSS color string. 6.14f adds
// gradient and image paints, so the field becomes a DISCRIMINATED UNION —
// every legal state has exactly one shape (illegal states are
// unrepresentable: a color carries no stops, an image carries no angle).
// "No fill" has ONE representation: the field absent or null (deliberately
// NO `{ kind: "none" }` variant — two shapes for one state would be its own
// illegal state).
//
// BACKWARD COMPATIBILITY (recorded judgment): drafts written by ≤6.14a
// store `background: "#aabbcc"` (a plain string). The union is the INTERNAL
// shape; legacy strings are normalized AT THE BOUNDARY — persistence.
// decodeDraft runs every stored document through `normalizeCanvasBackground`
// (string → color variant; garbage → null), so no user-visible migration and
// no legacy shape ever reaches the renderer/serializer/commands.

/** A solid CSS color (may carry alpha as #rrggbbaa — the S5 discipline). */
export interface CanvasColorBackground {
  kind: "color";
  color: string;
}

/**
 * A two-stop LINEAR gradient (recorded 6.14f judgment: angle + two stops is
 * the minimal gradient UI that reads as a gradient; no midpoints/radial in
 * v1). `angle` is in degrees, 0° = left→right (the SVG linearGradient's
 * default direction — SVG-native, so the export's x1/y1/x2/y2 math needs no
 * CSS-convention conversion), increasing CLOCKWISE in screen space (y down):
 * 90° runs top→bottom. The reducer normalizes to [0, 360) on store.
 */
export interface CanvasGradientBackground {
  kind: "gradient";
  angle: number;
  /** CSS color at the gradient's start (the x1/y1 end). */
  from: string;
  /** CSS color at the gradient's end (the x2/y2 end). */
  to: string;
}

/**
 * Image placement (recorded 6.14f judgment — three SVG-native placements,
 * no tiling: tile would add pattern plumbing for a niche case, and the three
 * cover the realistic needs):
 *   - "cover"   → preserveAspectRatio "xMidYMid slice"  (fills, crops — the
 *                 CSS background-image default; ALSO the default when a file
 *                 is picked, recorded)
 *   - "contain" → preserveAspectRatio "xMidYMid meet"   (whole image, letterboxed)
 *   - "stretch" → preserveAspectRatio "none"            (fills, distorts)
 */
export type CanvasImageFit = "cover" | "contain" | "stretch";

/**
 * An image paint. `src` is a SELF-CONTAINED source — the UI feeds it data
 * URIs (recorded 6.14f tradeoff: a data URI inflates the draft ~33% via
 * base64 and counts against the localStorage quota; the draft writer's
 * existing quota-failure toast is the honest failure mode. The alternative,
 * object URLs, do not survive reload — worse than the bloat). Any string the
 * browser can load is storable; the model does not police it (the UI is the
 * boundary that produces data URIs).
 */
export interface CanvasImageBackground {
  kind: "image";
  src: string;
  fit: CanvasImageFit;
}

/** The background union — "none" is the field being absent/null, not a variant. */
export type CanvasBackground =
  | CanvasColorBackground
  | CanvasGradientBackground
  | CanvasImageBackground;

/** The image-fit → SVG preserveAspectRatio mapping (renderer + serializer share it — one authority). */
export const IMAGE_FIT_PRESERVE_ASPECT_RATIO: Readonly<
  Record<CanvasImageFit, string>
> = {
  cover: "xMidYMid slice",
  contain: "xMidYMid meet",
  stretch: "none",
};

/** Normalize a gradient angle into [0, 360) — non-finite collapses to 0 (recorded). */
export function normalizeCanvasAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  return ((angle % 360) + 360) % 360;
}

/**
 * The boundary normalizer (Boundary Discipline): unknown stored/external data
 * → the union, or null ("no fill") for anything illegal. Handles the ≤6.14a
 * legacy shape (a plain color string) plus garbage fields; the fail-safe
 * direction is the drafts' own rule — garbage discards to no-fill, never
 * throws, never reaches the rest of the pipeline.
 */
export function normalizeCanvasBackground(
  value: unknown,
): CanvasBackground | null {
  // Legacy (≤6.14a drafts): a plain CSS color string.
  if (typeof value === "string") {
    return value === "" ? null : { kind: "color", color: value };
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as {
    kind?: unknown;
    color?: unknown;
    angle?: unknown;
    from?: unknown;
    to?: unknown;
    src?: unknown;
    fit?: unknown;
  };
  switch (v.kind) {
    case "color":
      return typeof v.color === "string" && v.color !== ""
        ? { kind: "color", color: v.color }
        : null;
    case "gradient": {
      if (typeof v.from !== "string" || v.from === "") return null;
      if (typeof v.to !== "string" || v.to === "") return null;
      const angle =
        typeof v.angle === "number" ? normalizeCanvasAngle(v.angle) : 0;
      return { kind: "gradient", angle, from: v.from, to: v.to };
    }
    case "image": {
      if (typeof v.src !== "string" || v.src === "") return null;
      const fit: CanvasImageFit =
        v.fit === "contain" || v.fit === "stretch" ? v.fit : "cover";
      return { kind: "image", src: v.src, fit };
    }
    default:
      return null; // unknown/missing kind → no fill (fail-safe, as above)
  }
}

/**
 * Deep equality for the union — the reducer's no-op signal (reference
 * identity cannot detect "the same gradient, new object", which would stack
 * empty undo entries). Angles compare as STORED (callers normalize first —
 * the reducer does, via normalizeCanvasAngle).
 */
export function sameCanvasBackground(
  a: CanvasBackground | null,
  b: CanvasBackground | null,
): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case "color":
      return a.color === (b as CanvasColorBackground).color;
    case "gradient": {
      const other = b as CanvasGradientBackground;
      return a.angle === other.angle && a.from === other.from && a.to === other.to;
    }
    case "image": {
      const other = b as CanvasImageBackground;
      return a.src === other.src && a.fit === other.fit;
    }
  }
}

/** The gradient line (x1,y1 → x2,y2) for an angle over a w×h page. */
export interface CanvasGradientLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The userSpaceOnUse gradient line covering a w×h page at `angleDeg`
 * (canvasGradientLine's angle convention: 0° = left→right, clockwise, y
 * down). The line is centered on the page and spans the page's projection
 * along the gradient direction (|w·cos θ| + |h·sin θ|), so the full page is
 * covered at any angle (corners included at 45°). ONE function shared by the
 * renderer and the serializer — the live canvas and the download can never
 * disagree about gradient geometry.
 */
export function canvasGradientLine(
  width: number,
  height: number,
  angleDeg: number,
): CanvasGradientLine {
  const rad = (angleDeg * Math.PI) / 180;
  const dx = Math.cos(rad);
  const dy = Math.sin(rad);
  const len = Math.abs(width * dx) + Math.abs(height * dy);
  const cx = width / 2;
  const cy = height / 2;
  return {
    x1: cx - (dx * len) / 2,
    y1: cy - (dy * len) / 2,
    x2: cx + (dx * len) / 2,
    y2: cy + (dy * len) / 2,
  };
}

// ---------------------------------------------------------------------------
// Document
// ---------------------------------------------------------------------------

/** The editable document: canvas size + shapes in z-order. Plain, serializable data. */
export interface EditorDocument {
  canvas: {
    width: number;
    height: number;
    /**
     * Canvas background paint (TODO 6.14a, extended 6.14f): the union above,
     * or null/absent for "no fill" — the editor then shows white paper, or
     * the checkerboard when the view's `showCheckerboard` is on (the
     * transparency visualization). OPTIONAL on purpose: documents that
     * predate the field (imported SVGs, test literals) carry no key and read
     * as null; ≤6.14a drafts store a plain color string and are normalized
     * at the persistence boundary (normalizeCanvasBackground).
     * Export semantics (decided 6.14f): serialize.ts EMITS the background
     * (WYSIWYG — the paint is document state the operator set and sees);
     * parse does not reconstruct it (recorded in serialize.ts).
     */
    background?: CanvasBackground | null;
  };
  /** Document order = z-order (first = bottom, §2.1.5). */
  shapes: readonly Shape[];
}

/** Canvas-size bounds (px) — the §5.2 input precedent, enforced by the reducer. */
export const CANVAS_MIN_SIZE = 16;
export const CANVAS_MAX_SIZE = 8192;

/** Default canvas — the §4.2 parser-fallback size, reused for "new canvas". */
export const DEFAULT_CANVAS_WIDTH = 800;
export const DEFAULT_CANVAS_HEIGHT = 600;

/** A fresh empty document (the "new canvas" state, adjudication #11). */
export function createDefaultDocument(): EditorDocument {
  return {
    canvas: { width: DEFAULT_CANVAS_WIDTH, height: DEFAULT_CANVAS_HEIGHT },
    shapes: [],
  };
}

// ---------------------------------------------------------------------------
// View state (P2 — view-level: NOT undoable, NOT persisted, §2.1.1/§2.1.2)
// ---------------------------------------------------------------------------

/** Zoom clamp bounds — recorded in §2.1.1 ("generous both ways"). */
export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 8;

/** Grid pitch in v1 — constant 10 px; the field exists so a settings UI is additive later (§2.1.2). */
export const DEFAULT_GRID_SIZE = 10;

/**
 * View state of the canvas: zoom/pan (§2.1.1) + grid/snap flags (§2.1.2).
 * Mutated only through `commands.setView`; never enters the undo stacks.
 *
 * Recorded S1 judgment for the two flags' defaults: snapping ON (guides are
 * transient gesture chrome and help by default), grid OFF (visual noise is
 * opt-in). The toolbar toggles in S7 flip them; nothing core depends on it.
 */
export interface EditorViewState {
  zoom: number;
  panX: number;
  panY: number;
  showGrid: boolean;
  snapEnabled: boolean;
  gridSize: number;
  /**
   * Checkerboard transparency visualization (TODO 6.14a): when on, the page
   * surface paints the checkerboard pattern under the canvas background
   * (image-editor style). VIEW state like showGrid — display-only, never
   * undoable, never persisted, never exported (§2.1.1/§2.1.2).
   */
  showCheckerboard: boolean;
}

/** A fresh default view — also the reset target (§2.1.1: a stale zoom on a different file is worse than a reset). */
export function createDefaultView(): EditorViewState {
  return {
    zoom: 1,
    panX: 0,
    panY: 0,
    showGrid: false,
    snapEnabled: true,
    gridSize: DEFAULT_GRID_SIZE,
    showCheckerboard: false,
  };
}

/** Clamp a zoom value into [ZOOM_MIN, ZOOM_MAX]. Callers guard finiteness (setView does). */
export function clampZoom(zoom: number): number {
  return Math.min(Math.max(zoom, ZOOM_MIN), ZOOM_MAX);
}

// ---------------------------------------------------------------------------
// Editor state — the store's snapshot shape (§3.3)
// ---------------------------------------------------------------------------

/** Default tool id (the select tool; S3 registers the tool implementations). */
export const SELECT_TOOL_ID = "select";

/**
 * The full editor snapshot. Undo/redo stacks live OUTSIDE this object
 * (bus-internal) so the snapshot stays plain serializable data (§3.6);
 * only the boolean flags ride along so UI reacts through the bridge.
 */
export interface EditorState {
  document: EditorDocument;
  /** Multi-select since P2 (#17, §2.1.3): always a subset of live shape ids. */
  selection: readonly string[];
  activeToolId: string;
  view: EditorViewState;
  canUndo: boolean;
  canRedo: boolean;
}

/** The initial snapshot for a new editor instance (deterministic — SSR-safe, §1.2). */
export function createInitialState(document?: EditorDocument): EditorState {
  return {
    document: document ?? createDefaultDocument(),
    selection: [],
    activeToolId: SELECT_TOOL_ID,
    view: createDefaultView(),
    canUndo: false,
    canRedo: false,
  };
}