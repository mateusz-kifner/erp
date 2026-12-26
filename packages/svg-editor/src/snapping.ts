// Snapping math (step 6.8, stage S2; design: docs/svg-editor-plan.md
// §2.1.2 — operator decision #15, binding).
//
// Pure shape-vs-shape edge/center comparison in WORLD space: for each axis,
// the candidate's three anchors (start / center / end of its world AABB)
// are compared against every target's three anchors PLUS the canvas edges
// and canvas center lines; the smallest-offset pair within tolerance wins,
// independently per axis (an x snap never suppresses a y snap — recorded).
//
// TOLERANCE IS SCREEN-CONSTANT (§2.1.2): SNAP_TOLERANCE_PX = 6 screen px;
// the CALLER computes `toleranceUser = SNAP_TOLERANCE_PX / view.zoom` —
// this pure function takes user units (the same convention the plan records
// for handle-grab px constants). That is why snapping needs zoom handled
// OUTSIDE the math.
//
// Recorded S2 decisions (operator asleep — best judgment, undoable):
//   - ONE winning pair per axis → one guide line per axis (the plan's
//     "picks the smallest-offset anchor pair" read literally; multiple
//     simultaneous guides per axis are an additive overlay refinement).
//   - Ties (two pairs at the same |offset|) resolve to the FIRST found in
//     a fixed iteration order: candidate anchors [start, center, end] ×
//     targets in the given order (each target's [start, center, end]),
//     then the canvas anchors [start, center, end]. Deterministic.
//   - The tolerance comparison is INCLUSIVE (|offset| ≤ tolerance snaps).
//   - A zero delta with a guide is valid (already-aligned: the guide shows
//     the alignment, nothing moves).
//   - CALLERS must exclude the dragged shape's own box from `targets` —
//     including it would always win at offset 0 (self-snap). The S3 tool
//     owns that filtering; the pure function documents the rule.
//   - Grid snapping is NOT part of this module: the v1 grid is a visual
//     `<pattern>` overlay (§2.1.2/#16), and `gridSize` exists in view state
//     for a future settings UI. Shape-vs-shape + canvas is the whole snap.

import type { WorldBox } from "./geometry";

/** Screen-constant snap tolerance in px (§2.1.2). Caller: `tolUser = 6 / zoom`. */
export const SNAP_TOLERANCE_PX = 6;

/** An alignment guide line to draw during a snap-aware gesture (§2.1.2). */
export interface Guide {
  axis: "x" | "y";
  /** The aligned position (the target's anchor the candidate snapped to). */
  pos: number;
  /** What it snapped to — a shape id or the canvas itself. */
  targetId: string | "canvas";
}

/** The result of one `snapDelta` call (§2.1.2 signature). */
export interface SnapResult {
  dx: number;
  dy: number;
  /** 0–2 guides (one per axis that snapped); gesture chrome, not model state. */
  guides: readonly Guide[];
}

/** The candidate's three anchors on one axis: start / center / end. */
function anchors(box: WorldBox, axis: "x" | "y"): readonly number[] {
  const start = axis === "x" ? box.x : box.y;
  const size = axis === "x" ? box.width : box.height;
  return [start, start + size / 2, start + size];
}

interface AnchorRef {
  pos: number;
  targetId: string;
}

/**
 * Best (smallest |offset|, within tolerance) anchor alignment on one axis.
 * Iteration order fixes tie-breaking deterministically (see module header).
 */
function bestAxisSnap(
  candidateAnchors: readonly number[],
  targetRefs: readonly AnchorRef[],
  tolerance: number,
  axis: "x" | "y",
): { offset: number; guide: Guide } | null {
  let best: { offset: number; guide: Guide } | null = null;
  for (const c of candidateAnchors) {
    for (const t of targetRefs) {
      const offset = t.pos - c;
      if (Math.abs(offset) <= tolerance) {
        if (best === null || Math.abs(offset) < Math.abs(best.offset)) {
          best = { offset, guide: { axis, pos: t.pos, targetId: t.targetId } };
        }
      }
    }
  }
  return best;
}

/**
 * The snap delta for dragging `candidate` (a world AABB — for multi-select,
 * the union box of the selection; members ride the same delta, §2.1.3).
 *
 * `targets` are the OTHER shapes' world boxes (exclude the candidate's own
 * box — see the module header). `canvas` is the document canvas size in
 * user units. `toleranceUser` is the screen-constant tolerance converted by
 * the caller (SNAP_TOLERANCE_PX / zoom).
 *
 * Axes are independent: x-edge snapping does not suppress y-center snapping
 * (§2.1.2, recorded). Returns { dx, dy, guides } — guides are transient
 * overlay input for the renderer (S6), never model state.
 */
export function snapDelta(
  candidate: WorldBox,
  targets: readonly { id: string; box: WorldBox }[],
  canvas: { width: number; height: number },
  toleranceUser: number,
): SnapResult {
  const guides: Guide[] = [];

  // --- x axis: targets, then canvas edges + canvas center line.
  const xRefs: AnchorRef[] = [];
  for (const t of targets) {
    for (const pos of anchors(t.box, "x")) {
      xRefs.push({ pos, targetId: t.id });
    }
  }
  xRefs.push(
    { pos: 0, targetId: "canvas" },
    { pos: canvas.width / 2, targetId: "canvas" },
    { pos: canvas.width, targetId: "canvas" },
  );
  const bestX = bestAxisSnap(anchors(candidate, "x"), xRefs, toleranceUser, "x");

  // --- y axis: same, with the canvas's y anchors.
  const yRefs: AnchorRef[] = [];
  for (const t of targets) {
    for (const pos of anchors(t.box, "y")) {
      yRefs.push({ pos, targetId: t.id });
    }
  }
  yRefs.push(
    { pos: 0, targetId: "canvas" },
    { pos: canvas.height / 2, targetId: "canvas" },
    { pos: canvas.height, targetId: "canvas" },
  );
  const bestY = bestAxisSnap(anchors(candidate, "y"), yRefs, toleranceUser, "y");

  if (bestX !== null) guides.push(bestX.guide);
  if (bestY !== null) guides.push(bestY.guide);

  return {
    dx: bestX?.offset ?? 0,
    dy: bestY?.offset ?? 0,
    guides,
  };
}