// Pure geometry for the SVG editor (step 6.8, stage S2; design:
// docs/svg-editor-plan.md §3.3 + the P2 additions §2.1).
//
// EVERYTHING is pure math: number-in/number-out, no React, no DOM, no
// SVG.js, zero runtime deps (§1.3 consequence 2). Hit-testing is pure
// USER-SPACE geometry with an INJECTED transform: the app boundary
// (SvgCanvas, S6) converts screen coords once per gesture via
// getScreenCTM().inverse() — which includes the viewBox transform, so it
// stays zoom-correct at any zoom (§2.1.1/§8.15) — and this module never
// sees a DOM matrix. Tests inject identity/synthetic matrices.
//
// Recorded S2 decisions (operator asleep — best judgment, undoable):
//   - Matrix6 is `[a b c d e f]` row-major as in `transform="matrix(...)"`;
//     `mul(a, b)` applies b FIRST (the SVG transform-list convention) —
//     numerically identical to the test-side reference helpers S1 left in
//     commands.test.ts/editor-store.test.ts (§7 handoff note).
//   - `invert` returns null for strictly singular / non-finite matrices;
//     a shape with a singular transform is not hittable (pointInShape
//     false) — degenerate, and honest.
//   - Handle geometry lives on the axis-aligned WORLD AABB (the worldBox
//     seam), not a rotated local box — matches the plan's worldBox-based
//     selection model for single AND multi selection; screen-constant
//     handle chrome is a renderer-overlay concern (S6). TODO 6.14b
//     revision: the ROTATE handle ORBITS the AABB center with the
//     object's rotation (`handlePositions`'s rotationDeg + `gizmoRotationDeg`);
//     the resize handles stay on the AABB (it anchors move/scale/snap).
//   - Point-coordinate px constants (handle grab radius, rotate offset)
//     are USER units in the pure layer; callers scale screen-constant
//     values by 1/zoom — the same convention §2.1.2 records for snap
//     tolerance ("computed by the caller; pure function takes user units").
//   - Hit model = geometric FILL region per kind (an enclosed region
//     counts even when the fill paint is none); line/polyline (no region)
//     get the plan's distance-to-segment grab ≤ max(strokeWidth, 4).
//     A stroke-grab extension for closed kinds is a named additive seam,
//     not built in v1 (plan-literal).

import {
  clampZoom,
  type EditorViewState,
  type Matrix6,
  type PathShape,
  type Shape,
} from "./model";
import {
  parsePath,
  PathParseError,
  pathLocalBox,
  pointInPath,
  type PathCommand,
} from "./path";

// ---------------------------------------------------------------------------
// Core types
// ---------------------------------------------------------------------------

/** A point in user/world space. */
export type Point = readonly [number, number];

/** An axis-aligned box in user/world space (width/height ≥ 0). */
export interface WorldBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------
// Matrix operations (§3.3 — all composition math lives here)
// ---------------------------------------------------------------------------

/**
 * Matrix product — the SVG transform-list convention: `mul(a, b)` applies
 * `b` FIRST, then `a` (a `transform="a b"` attribute list). Numerically
 * identical to the reference helpers S1 left in the test files.
 */
export function mul(a: Matrix6, b: Matrix6): Matrix6 {
  const [a1, b1, c1, d1, e1, f1] = a;
  const [a2, b2, c2, d2, e2, f2] = b;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

/** Transform one point: `x' = a·x + c·y + e`, `y' = b·x + d·y + f`. */
export function applyToPoint(m: Matrix6, x: number, y: number): Point {
  const [a, b, c, d, e, f] = m;
  return [a * x + c * y + e, b * x + d * y + f];
}

/**
 * Matrix inverse; null when strictly singular (det = 0) or non-finite.
 * Near-singular matrices are NOT rejected (only det === 0) — hit-testing
 * stays available for extreme-but-invertible transforms.
 */
export function invert(m: Matrix6): Matrix6 | null {
  const [a, b, c, d, e, f] = m;
  // Non-finite INPUT components are rejected too (the det check alone would
  // let NaN e/f through into the translation column).
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(c) ||
    !Number.isFinite(d) ||
    !Number.isFinite(e) ||
    !Number.isFinite(f)
  ) {
    return null;
  }
  const det = a * d - b * c;
  if (!Number.isFinite(det) || det === 0) return null;
  const inv = 1 / det;
  return [
    d * inv,
    -b * inv,
    -c * inv,
    a * inv,
    (c * f - d * e) * inv,
    (b * e - a * f) * inv,
  ];
}

/** Translation matrix. */
export function translate(tx: number, ty: number): Matrix6 {
  return [1, 0, 0, 1, tx, ty];
}

/** Scale matrix (about the origin). */
export function scale(sx: number, sy: number): Matrix6 {
  return [sx, 0, 0, sy, 0, 0];
}

/** Rotation by `deg` degrees (about the origin; SVG y-down → positive = clockwise on screen). */
export function rotateDeg(deg: number): Matrix6 {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cos, sin, -sin, cos, 0, 0];
}

/** Rotation by `deg` around an arbitrary center — T(c)·R·T(−c). */
export function rotationAround(
  cx: number,
  cy: number,
  deg: number,
): Matrix6 {
  return mul(translate(cx, cy), mul(rotateDeg(deg), translate(-cx, -cy)));
}

/**
 * Scale by (sx, sy) around an arbitrary center — T(c)·S·T(−c).
 * S3 additive seam (recorded): the select tool's handle scaling anchors on
 * the corner/edge opposite the dragged handle of the selection's union box
 * (§3.5/§2.1.3); composition math lives in this module per §3.3, and this
 * mirrors `rotationAround`.
 */
export function scaleAround(
  cx: number,
  cy: number,
  sx: number,
  sy: number,
): Matrix6 {
  return mul(translate(cx, cy), mul(scale(sx, sy), translate(-cx, -cy)));
}

/** Skew along x (SVG `skewX(a)`, degrees): matrix(1 0 tan(a) 1 0 0). */
export function skewXDeg(deg: number): Matrix6 {
  return [1, 0, Math.tan((deg * Math.PI) / 180), 1, 0, 0];
}

/** Skew along y (SVG `skewY(a)`, degrees): matrix(1 tan(a) 0 1 0 0). */
export function skewYDeg(deg: number): Matrix6 {
  return [1, Math.tan((deg * Math.PI) / 180), 0, 1, 0, 0];
}

/**
 * The rotation angle (DEGREES) a matrix encodes: the angle of the image of
 * the local +x axis, `atan2(b, a)` (SVG y-down: positive = clockwise on
 * screen). Translation/scale components do not affect it; a degenerate
 * matrix (a = b = 0) reads 0 — atan2(0, 0). TODO 6.14b.
 */
export function matrixRotationDeg(matrix: Matrix6): number {
  return (Math.atan2(matrix[1], matrix[0]) * 180) / Math.PI;
}

// ---------------------------------------------------------------------------
// Shape boxes (the shapeLocalBox seam — §3.3: every downstream consumer
// (hit-testing, handles, marquee, snapping, layers icons) works off these)
// ---------------------------------------------------------------------------

/** Polygon/polyline points → local AABB; empty/degenerate → zero box at the origin. */
function pointsLocalBox(
  points: readonly (readonly [number, number])[],
): WorldBox {
  if (points.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/**
 * Local (pre-transform) AABB per shape kind. Recorded edge-case behavior:
 *   - rect/polyline/polygon with negative extents normalize (min/max);
 *   - ellipse uses |rx|/|ry| (negative radii are invalid SVG; defensive);
 *   - path delegates to path.ts flattening (accurate to the ε);
 *   - empty polylines/polygons and paths with malformed `d` yield a
 *     zero-area box at the origin — geometry queries never throw.
 */
export function shapeLocalBox(shape: Shape): WorldBox {
  switch (shape.kind) {
    case "rect": {
      const x = Math.min(shape.x, shape.x + shape.width);
      const y = Math.min(shape.y, shape.y + shape.height);
      return { x, y, width: Math.abs(shape.width), height: Math.abs(shape.height) };
    }
    case "ellipse": {
      const rx = Math.abs(shape.rx);
      const ry = Math.abs(shape.ry);
      return {
        x: shape.cx - rx,
        y: shape.cy - ry,
        width: 2 * rx,
        height: 2 * ry,
      };
    }
    case "line": {
      return {
        x: Math.min(shape.x1, shape.x2),
        y: Math.min(shape.y1, shape.y2),
        width: Math.abs(shape.x2 - shape.x1),
        height: Math.abs(shape.y2 - shape.y1),
      };
    }
    case "polyline":
    case "polygon": {
      return pointsLocalBox(shape.points);
    }
    case "path": {
      return pathLocalBox(shape);
    }
  }
}

/**
 * World AABB of a local box under a matrix: transform the four corners,
 * re-bounds. Exact for translation/scale; for rotation the AABB grows to
 * the rotated extent (the honest enclosing box).
 */
export function worldBox(box: WorldBox, matrix: Matrix6): WorldBox {
  const [x0, y0] = applyToPoint(matrix, box.x, box.y);
  const [x1, y1] = applyToPoint(matrix, box.x + box.width, box.y);
  const [x2, y2] = applyToPoint(matrix, box.x + box.width, box.y + box.height);
  const [x3, y3] = applyToPoint(matrix, box.x, box.y + box.height);
  const minX = Math.min(x0, x1, x2, x3);
  const minY = Math.min(y0, y1, y2, y3);
  const maxX = Math.max(x0, x1, x2, x3);
  const maxY = Math.max(y0, y1, y2, y3);
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** World AABB of a shape: local box × transform. */
export function shapeWorldBox(shape: Shape): WorldBox {
  return worldBox(shapeLocalBox(shape), shape.transform);
}

/**
 * World AABB of a path shape (plan §2.1.8 names `pathWorldBox(shape)`).
 * PLACEMENT NOTE (recorded judgment): the plan lists this under path.ts's
 * math surface, but it needs the matrix layer (applyToPoint/worldBox),
 * which lives here; path.ts stays a runtime leaf (parse/flatten/contain/
 * local-box only). Behavior is exactly the plan's: AABB of the flattened
 * points × transform.
 */
export function pathWorldBox(shape: PathShape): WorldBox {
  return shapeWorldBox(shape);
}

/**
 * The shape's transform with the ROTATION component removed (TODO 6.14b —
 * the `reset-rotation` command's math): pivot the matrix about the shape's
 * WORLD-BOX center by −(its rotation angle), so the shape stays IN PLACE
 * and its rotation reads 0. Scale/skew survive — the pivot cancels only
 * the rotation. A rotation-free shape comes back the SAME reference (the
 * reducer's no-op discipline keeps empty undo entries out of the stack).
 */
export function unrotatedMatrix(shape: Shape): Matrix6 {
  const angleDeg = matrixRotationDeg(shape.transform);
  if (angleDeg === 0) return shape.transform;
  const box = shapeWorldBox(shape);
  return mul(
    rotationAround(box.x + box.width / 2, box.y + box.height / 2, -angleDeg),
    shape.transform,
  );
}

// ---------------------------------------------------------------------------
// Hit-testing — pure user-space, CTM-injected (§1.3 consequence 2)
// ---------------------------------------------------------------------------

/** Minimum stroke grab (user units) — the plan's "4 px grab" for line-ish kinds. */
const MIN_STROKE_GRAB = 4;

/** Distance from a point to a segment (degenerate segment → point distance). */
function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0) {
    t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.min(Math.max(t, 0), 1);
  }
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** Build the closed-contour command list of a polygon's points (for pointInPath). */
function polygonCommands(
  points: readonly (readonly [number, number])[],
): readonly PathCommand[] {
  const first = points[0];
  if (first === undefined) return [];
  const cmds: PathCommand[] = [{ type: "moveTo", x: first[0], y: first[1] }];
  for (let i = 1; i < points.length; i += 1) {
    const p = points[i];
    if (p) cmds.push({ type: "lineTo", x: p[0], y: p[1] });
  }
  cmds.push({ type: "closePath" });
  return cmds;
}

/**
 * Point-in-shape test (plan §3.3). The point (x, y) is in USER/WORLD space
 * (post CTM-injection); the shape's own transform is undone via `invert`,
 * then the kind rule applies:
 *   - rect: inside the (normalized) box, boundary inclusive;
 *   - ellipse: ((lx−cx)/rx)² + ((ly−cy)/ry)² ≤ 1 (degenerate zero radius →
 *     only the center point hits);
 *   - line: distance-to-segment ≤ max(strokeWidth, 4) — the plan's grab;
 *   - polyline: the line rule over every segment (§3.3 "polyline = the
 *     line rule");
 *   - polygon: nonzero winding over the closed contour (PolygonShape
 *     carries no fillRule field — the SVG initial fill-rule is nonzero);
 *   - path: pointInPath with the shape's fillRule; a malformed `d` is a
 *     miss (never a throw).
 * A singular transform makes the shape unhittable (recorded).
 */
export function pointInShape(shape: Shape, x: number, y: number): boolean {
  const inv = invert(shape.transform);
  if (inv === null) return false;
  const [lx, ly] = applyToPoint(inv, x, y);

  switch (shape.kind) {
    case "rect": {
      const minX = Math.min(shape.x, shape.x + shape.width);
      const minY = Math.min(shape.y, shape.y + shape.height);
      const maxX = minX + Math.abs(shape.width);
      const maxY = minY + Math.abs(shape.height);
      return lx >= minX && lx <= maxX && ly >= minY && ly <= maxY;
    }
    case "ellipse": {
      const rx = Math.abs(shape.rx);
      const ry = Math.abs(shape.ry);
      if (rx === 0 || ry === 0) {
        return lx === shape.cx && ly === shape.cy;
      }
      const dx = (lx - shape.cx) / rx;
      const dy = (ly - shape.cy) / ry;
      return dx * dx + dy * dy <= 1;
    }
    case "line": {
      const grab = Math.max(shape.style.strokeWidth, MIN_STROKE_GRAB);
      return (
        distToSegment(lx, ly, shape.x1, shape.y1, shape.x2, shape.y2) <= grab
      );
    }
    case "polyline": {
      const grab = Math.max(shape.style.strokeWidth, MIN_STROKE_GRAB);
      const pts = shape.points;
      for (let i = 0; i + 1 < pts.length; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        if (!a || !b) continue;
        if (distToSegment(lx, ly, a[0], a[1], b[0], b[1]) <= grab) {
          return true;
        }
      }
      return false;
    }
    case "polygon": {
      return pointInPath([lx, ly], polygonCommands(shape.points), "nonzero");
    }
    case "path": {
      let cmds: readonly PathCommand[];
      try {
        cmds = parsePath(shape.d);
      } catch (err) {
        if (err instanceof PathParseError) return false;
        throw err;
      }
      return pointInPath([lx, ly], cmds, shape.fillRule);
    }
  }
}

/**
 * Topmost shape at a user-space point: document order IS z-order (first =
 * bottom, §2.1.5), so the walk runs TOP-DOWN and the first hit wins.
 * null when nothing is hit.
 */
export function topmostAt(
  shapes: readonly Shape[],
  x: number,
  y: number,
): Shape | null {
  for (let i = shapes.length - 1; i >= 0; i -= 1) {
    const shape = shapes[i];
    if (!shape) continue;
    if (pointInShape(shape, x, y)) return shape;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Selection handles (§3.3/§3.5 — 8 resize + 1 rotate, world space)
// ---------------------------------------------------------------------------

export type HandleId =
  | "nw"
  | "n"
  | "ne"
  | "e"
  | "se"
  | "s"
  | "sw"
  | "w"
  | "rotate";

export interface Handle {
  id: HandleId;
  x: number;
  y: number;
}

/**
 * Rotate-handle offset above the box's top edge, in USER units. Recorded:
 * screen-constant chrome is the renderer's call (S6) — pass a scaled
 * offset here when it wants one; the pure layer stays zoom-invariant.
 */
export const ROTATE_HANDLE_OFFSET = 24;

/** Default handle grab radius in USER units (same caller-scales convention). */
export const HANDLE_HIT_RADIUS = 8;

/**
 * The rotation the selection gizmo should show (DEGREES, TODO 6.14b): the
 * transform angle of the FIRST shape of `shapes` (document order — the
 * order both chrome consumers derive their selection in). Single selection
 * is exact; multi-selection tracks the first member (a group has no common
 * rotation — recorded 6.14b judgment). Empty input → 0.
 */
export function gizmoRotationDeg(shapes: readonly Shape[]): number {
  const first = shapes[0];
  if (first === undefined) return 0;
  return matrixRotationDeg(first.transform);
}

/**
 * The 9 selection handles of a world box: 8 resize (corners + edge
 * midpoints, clockwise from north-west) + 1 rotate above the top edge.
 * One pure function feeds BOTH the renderer's overlay and the tool's
 * hit-testing — no divergence possible (§3.5).
 *
 * `rotationDeg` (TODO 6.14b): the rotate handle ORBITS the box center with
 * the object's rotation instead of sitting fixed above the top edge — the
 * gizmo tracks the object. The 8 resize handles stay on the axis-aligned
 * box: the world AABB anchors move/scale/snap (recorded S2/S3 behavior),
 * and rotation 0 (the default) reproduces the pre-6.14b placement exactly.
 */
export function handlePositions(
  box: WorldBox,
  rotateOffset: number = ROTATE_HANDLE_OFFSET,
  rotationDeg: number = 0,
): readonly Handle[] {
  const { x, y, width, height } = box;
  const cx = x + width / 2;
  const cy = y + height / 2;
  // Canonical rotate position (above the top edge), rotated about the box
  // center. rotationDeg 0 is EXACT: rotationAround(cx, cy, 0) is the exact
  // identity, so the unrotated placement keeps its exact numbers.
  const [rx, ry] = applyToPoint(
    rotationAround(cx, cy, rotationDeg),
    cx,
    y - rotateOffset,
  );
  return [
    { id: "nw", x, y },
    { id: "n", x: cx, y },
    { id: "ne", x: x + width, y },
    { id: "e", x: x + width, y: cy },
    { id: "se", x: x + width, y: y + height },
    { id: "s", x: cx, y: y + height },
    { id: "sw", x, y: y + height },
    { id: "w", x, y: cy },
    { id: "rotate", x: rx, y: ry },
  ];
}

/**
 * Where the ray from a box's CENTER along (dirX, dirY) crosses the box
 * boundary (TODO 6.14b — the rotate stem anchors on the box edge along the
 * ROTATED handle direction instead of always leaving the top edge). A zero
 * direction returns the center; any other direction exits through the
 * nearest edge the ray points at (the center is always inside a
 * width/height ≥ 0 box, so the exit parameter is ≥ 0).
 */
export function boxEdgePoint(
  box: WorldBox,
  dirX: number,
  dirY: number,
): Point {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  let t = Number.POSITIVE_INFINITY;
  if (dirX !== 0) {
    const edgeX = dirX > 0 ? box.x + box.width : box.x;
    t = Math.min(t, (edgeX - cx) / dirX);
  }
  if (dirY !== 0) {
    const edgeY = dirY > 0 ? box.y + box.height : box.y;
    t = Math.min(t, (edgeY - cy) / dirY);
  }
  if (!Number.isFinite(t)) return [cx, cy];
  return [cx + t * dirX, cy + t * dirY];
}

/**
 * The handle under a user-space point, or null. Nearest wins; ties resolve
 * to the earlier entry in `handlePositions` order (deterministic). The
 * radius is inclusive; default `HANDLE_HIT_RADIUS` user units.
 */
export function handleHit(
  handles: readonly Handle[],
  x: number,
  y: number,
  radius: number = HANDLE_HIT_RADIUS,
): Handle | null {
  const radiusSq = radius * radius;
  let best: Handle | null = null;
  let bestSq = Number.POSITIVE_INFINITY;
  for (const h of handles) {
    const dx = h.x - x;
    const dy = h.y - y;
    const sq = dx * dx + dy * dy;
    // Inclusive at the radius (sq ≤ r²); strict improvement replaces, so
    // equal-distance ties keep the EARLIER entry (matches the doc above).
    if (sq <= radiusSq && sq < bestSq) {
      best = h;
      bestSq = sq;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Multi-selection geometry (P2 §2.1.3)
// ---------------------------------------------------------------------------

/**
 * Union AABB of the given shapes' world boxes — the anchor for
 * multi-transforms, snapping and readouts (§2.1.3). Input is the SELECTED
 * shapes (the caller filters by `selection`; the store prunes dead ids, so
 * selection ⊆ live shapes). null for an empty input.
 */
export function selectionWorldBox(
  shapes: readonly Shape[],
): WorldBox | null {
  let box: WorldBox | null = null;
  for (const shape of shapes) {
    const wb = shapeWorldBox(shape);
    if (box === null) {
      box = wb;
      continue;
    }
    const minX = Math.min(box.x, wb.x);
    const minY = Math.min(box.y, wb.y);
    const maxX = Math.max(box.x + box.width, wb.x + wb.width);
    const maxY = Math.max(box.y + box.height, wb.y + wb.height);
    box = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }
  return box;
}

/**
 * Marquee intersection (§2.1.3): ids of shapes whose world AABB intersects
 * `rect`, in document order. RECORDED: intersection is INCLUSIVE — boxes
 * touching at an edge count as selected (mainstream marquee behavior).
 * Boxes must be normalized (width/height ≥ 0); the dragging tool normalizes
 * its rubber-band before calling.
 */
export function shapesInRect(
  shapes: readonly Shape[],
  rect: WorldBox,
): readonly string[] {
  const ids: string[] = [];
  for (const shape of shapes) {
    const wb = shapeWorldBox(shape);
    const intersects =
      wb.x <= rect.x + rect.width &&
      wb.x + wb.width >= rect.x &&
      wb.y <= rect.y + rect.height &&
      wb.y + wb.height >= rect.y;
    if (intersects) ids.push(shape.id);
  }
  return ids;
}

// ---------------------------------------------------------------------------
// Zoom math (P2 §2.1.1 — cursor-anchored zoom)
// ---------------------------------------------------------------------------

/**
 * Zoom the view about a fixed user-space point (the cursor's document
 * position), keeping that point pinned on screen:
 *
 *     zoom' = clamp(zoom · factor)
 *     pan'  = userPoint − (userPoint − pan) · (zoom / zoom')   (per axis)
 *
 * PLAN-DOC CORRECTION (recorded, S1 precedent — doc NOT modified): §2.1.1
 * writes the pan formula as `· (zoom'/zoom)`; that does NOT pin the point
 * (it moves it by zoom'²/zoom). The stated INTENT — "keeps the document
 * point under the cursor fixed", pinned by a fixed-point unit assertion —
 * requires `· (zoom/zoom')`, which is what this implements (derivation:
 * screen ∝ (user − pan)·zoom, so pinning screen needs pan' = p − (p−pan)·
 * zoom/zoom'). The clamp interaction falls out: at clamped zoom the same
 * formula re-pins the point for the clamped zoom'.
 *
 * Recorded edge behavior: non-finite or ≤ 0 factor, or a non-finite user
 * point → the SAME view reference back (no-op discipline); a factor that
 * clamps to the current zoom also returns the same reference (no move).
 * Only zoom/panX/panY are touched; the rest of the view rides along.
 */
export function zoomAtPoint(
  view: EditorViewState,
  factor: number,
  userPoint: Point,
): EditorViewState {
  if (!Number.isFinite(factor) || factor <= 0) return view;
  const [ux, uy] = userPoint;
  if (!Number.isFinite(ux) || !Number.isFinite(uy)) return view;
  const zoom2 = clampZoom(view.zoom * factor);
  if (zoom2 === view.zoom) return view;
  const ratio = view.zoom / zoom2;
  return {
    ...view,
    zoom: zoom2,
    panX: ux - (ux - view.panX) * ratio,
    panY: uy - (uy - view.panY) * ratio,
  };
}