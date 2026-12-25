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
// Document
// ---------------------------------------------------------------------------

/** The editable document: canvas size + shapes in z-order. Plain, serializable data. */
export interface EditorDocument {
  canvas: {
    width: number;
    height: number;
    /**
     * Canvas background paint (TODO 6.14a): a CSS color, or null/absent for
     * "no fill" — the editor then shows white paper, or the checkerboard when
     * the view's `showCheckerboard` is on (the transparency visualization).
     * OPTIONAL on purpose: documents that predate the field (imported SVGs,
     * old drafts, test literals) simply carry no key and read as null.
     * Export is a DEFERRED seam (recorded 6.14a): serialize.ts does not emit
     * it yet — 6.14f decides color/gradient/image export semantics together.
     */
    background?: string | null;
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