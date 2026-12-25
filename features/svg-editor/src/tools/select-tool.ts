// The select tool (step 6.8, stage S3; design: docs/svg-editor-plan.md
// §3.5 + the P2 additions §2.1.2/§2.1.3).
//
// The recorded v1 behaviors this state machine implements (§3.5):
//   - pointerdown hit-tests the CURRENT SELECTION's handles first (8 scale
//     + 1 rotate, off the selection's union box), then `topmostAt` shapes,
//     then starts a marquee on empty canvas. Handle radius + rotate offset
//     are screen-constant chrome: scaled by 1/zoom (S2 handoff).
//   - shift+pointerdown on a shape toggles its id in the selection and the
//     gesture then drags the WHOLE post-toggle selection (§2.1.3 — plan
//     literal: a shape toggled OFF does not ride the drag, recorded).
//   - plain pointerdown on an unselected shape replaces the selection with
//     it; on an already-selected shape the whole selection is kept
//     (mainstream; recorded — collapsing would break multi-drag).
//   - MOVE composes a WORLD-space translation into each selected shape's
//     base matrix; when `view.snapEnabled` the raw delta is corrected by
//     S2's `snapDelta` under its caller contract: candidate = the union box
//     translated by the RAW delta, targets EXCLUDE the dragged shapes
//     (own-box exclusion), toleranceUser = SNAP_TOLERANCE_PX / zoom,
//     guides ride the gesture overlay (never model state).
//   - SCALE anchors on the corner/edge OPPOSITE the dragged handle of the
//     union box (§2.1.3); a zero-extent axis (e.g. a horizontal line's y)
//     does not scale. Factors may be negative (mirror) or zero (degenerate —
//     S2's recorded "singular transform is unhittable" behavior stands;
//     marquee + undo are the escape hatches; recorded).
//   - ROTATE is the RELATIVE angle delta from pointerdown about the union-
//     box center (no jump at grab time — recorded); Shift snaps to 15°.
//   - MARQUEE replaces the selection on pointerup (`shapesInRect`,
//     inclusive touching); pointerup within 3 px of pointerdown is a plain
//     click → deselect (§2.1.3). The threshold is screen-constant:
//     3 / zoom user units (the same caller-scales convention as snap
//     tolerance and handle radius; recorded).
//   - Every transform gesture dispatches TRANSIENT `transform-shapes` →
//     exactly ONE undo entry per gesture via the S1 bus's coalescing.
//   - Escape cancels an in-flight gesture (reverting dispatched transients
//     with one `undo`) or, with no gesture, deselects (§2 #13).
//
// Pure TS, no DOM: all coordinates are USER space (the app boundary injects
// the CTM — §3.7/§8.15); gesture state lives in the tool's closure scope.

import {
  HANDLE_HIT_RADIUS,
  ROTATE_HANDLE_OFFSET,
  gizmoRotationDeg,
  handleHit,
  handlePositions,
  mul,
  rotationAround,
  scaleAround,
  selectionWorldBox,
  shapeWorldBox,
  shapesInRect,
  topmostAt,
  translate,
  type Handle,
  type HandleId,
  type WorldBox,
} from "../geometry";
import {
  SELECT_TOOL_ID,
  type Matrix6,
  type Shape,
} from "../model";
import { SNAP_TOLERANCE_PX, snapDelta } from "../snapping";
import type { Tool, ToolContext, ToolPointerEvent } from "./types";

/** Marquee click threshold — SCREEN-CONSTANT px (§2.1.3; recorded). */
const CLICK_THRESHOLD_PX = 3;

/** Rotate Shift-snap increment in degrees (§3.5: "Shift snaps 15°"). */
const ROTATE_SNAP_DEG = 15;

/** One selected shape at gesture start: its id + its BASE matrix. */
interface GestureTarget {
  readonly id: string;
  readonly base: Matrix6;
}

type SelectGesture =
  | {
      kind: "move";
      originX: number;
      originY: number;
      targets: readonly GestureTarget[];
      /** The selection's union box at gesture start — the snap candidate's base (§2.1.2/§2.1.3). */
      startBox: WorldBox;
      /** Whether any transient was dispatched (drives endGesture/Escape handling). */
      dispatched: boolean;
    }
  | {
      kind: "scale";
      /** The anchor = the corner/edge OPPOSITE the dragged handle of the union box (§2.1.3). */
      anchorX: number;
      anchorY: number;
      /** The dragged edge's start position — the factor's reference (factor 1 there). */
      edgeX: number;
      edgeY: number;
      /** Edge handles fix one axis (the plan's "corner/edge" split; recorded). */
      scaleX: boolean;
      scaleY: boolean;
      targets: readonly GestureTarget[];
      dispatched: boolean;
    }
  | {
      kind: "rotate";
      centerX: number;
      centerY: number;
      /** atan2 at pointerdown — the applied rotation is a RELATIVE delta (no jump; recorded). */
      startAngle: number;
      targets: readonly GestureTarget[];
      dispatched: boolean;
    }
  | {
      kind: "marquee";
      originX: number;
      originY: number;
      /** The normalized rubber-band (world box), updated per move. */
      rect: WorldBox | null;
    };

/** The selected shapes' ids + base matrices, in document order. */
function collectTargets(
  shapes: readonly Shape[],
  ids: readonly string[],
): readonly GestureTarget[] {
  const wanted = new Set(ids);
  const targets: GestureTarget[] = [];
  for (const shape of shapes) {
    if (wanted.has(shape.id)) {
      targets.push({ id: shape.id, base: shape.transform });
    }
  }
  return targets;
}

/**
 * The scale anchor/edge geometry for a resize handle on the union box: the
 * anchor is the corner/edge OPPOSITE the handle (§2.1.3); edge handles
 * scale one axis only. `rotate` is unreachable here (the caller filters it).
 */
function scaleGeometryForHandle(
  handleId: HandleId,
  box: WorldBox,
): {
  anchorX: number;
  anchorY: number;
  edgeX: number;
  edgeY: number;
  scaleX: boolean;
  scaleY: boolean;
} {
  const left = box.x;
  const right = box.x + box.width;
  const top = box.y;
  const bottom = box.y + box.height;
  switch (handleId) {
    case "nw":
      return { anchorX: right, anchorY: bottom, edgeX: left, edgeY: top, scaleX: true, scaleY: true };
    case "n":
      return { anchorX: left, anchorY: bottom, edgeX: left, edgeY: top, scaleX: false, scaleY: true };
    case "ne":
      return { anchorX: left, anchorY: bottom, edgeX: right, edgeY: top, scaleX: true, scaleY: true };
    case "e":
      return { anchorX: left, anchorY: top, edgeX: right, edgeY: top, scaleX: true, scaleY: false };
    case "se":
      return { anchorX: left, anchorY: top, edgeX: right, edgeY: bottom, scaleX: true, scaleY: true };
    case "s":
      return { anchorX: left, anchorY: top, edgeX: left, edgeY: bottom, scaleX: false, scaleY: true };
    case "sw":
      return { anchorX: right, anchorY: top, edgeX: left, edgeY: bottom, scaleX: true, scaleY: true };
    case "w":
      return { anchorX: right, anchorY: top, edgeX: left, edgeY: top, scaleX: true, scaleY: false };
    case "rotate":
      return { anchorX: left, anchorY: top, edgeX: left, edgeY: top, scaleX: false, scaleY: false };
  }
}

/**
 * Scale factor from the anchor→edge span to the pointer:
 * `(pointer − anchor) / (edge − anchor)` — 1 at the handle's start
 * position, sign-correct for either edge direction. A ZERO span (the world
 * box is degenerate on that axis — e.g. a horizontal line's y) does not
 * scale (recorded: no division by zero, the axis stays put).
 */
function scaleFactor(edge: number, anchor: number, pointer: number): number {
  const span = edge - anchor;
  if (span === 0) return 1;
  return (pointer - anchor) / span;
}

function normalizeRect(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): WorldBox {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.abs(x1 - x0),
    height: Math.abs(y1 - y0),
  };
}

/** Dispatch one transient `transform-shapes` composing a world-space matrix onto every target's base. */
function dispatchTransform(
  ctx: ToolContext,
  targets: readonly GestureTarget[],
  worldMatrix: Matrix6,
): void {
  // mul(world, base): the world-space transform applies AFTER the shape's
  // own transform — mul(a, b) applies b FIRST (SVG transform-list order,
  // §3.3), so this is the world-space post-multiply the gestures need.
  ctx.dispatch(
    {
      type: "transform-shapes",
      changes: targets.map((t) => ({
        id: t.id,
        matrix: mul(worldMatrix, t.base),
      })),
    },
    { transient: true },
  );
}

export function createSelectTool(): Tool {
  // The tool's gesture scope (§3.5): drag origins, base matrices, snap
  // guides, the marquee band — transient, never in EditorState.
  let gesture: SelectGesture | null = null;

  return {
    id: SELECT_TOOL_ID,
    name: "Select",
    cursor: "default",

    onPointerDown(event, ctx) {
      if (event.button !== 0) return; // primary only (recorded)
      const state = ctx.getState();
      const { shapes } = state.document;
      const selection = state.selection;
      const selectedShapes = shapes.filter((s) =>
        selection.includes(s.id),
      );

      // 1) Handles of the current selection FIRST (§3.5). Screen-constant
      //    chrome: grab radius + rotate offset scale by 1/zoom. The rotate
      //    handle hit-tests at its ORBITED position (TODO 6.14b — the same
      //    gizmoRotationDeg the renderer draws from; no divergence).
      if (selectedShapes.length > 0) {
        const box = selectionWorldBox(selectedShapes);
        if (box !== null) {
          const handles = handlePositions(
            box,
            ROTATE_HANDLE_OFFSET / state.view.zoom,
            gizmoRotationDeg(selectedShapes),
          );
          const hit = handleHit(
            handles,
            event.x,
            event.y,
            HANDLE_HIT_RADIUS / state.view.zoom,
          );
          if (hit !== null) {
            gesture = startHandleGesture(hit, box, event, shapes, selection);
            return;
          }
        }
      }

      // 2) Shape hit → move gesture (with the §2.1.3 selection rules).
      const hitShape = topmostAt(shapes, event.x, event.y);
      if (hitShape !== null) {
        let ids: readonly string[];
        if (event.shift) {
          // Toggle in the selection; the gesture drags the WHOLE post-
          // toggle selection (§2.1.3 plan-literal — recorded).
          ids = selection.includes(hitShape.id)
            ? selection.filter((id) => id !== hitShape.id)
            : [...selection, hitShape.id];
          ctx.select(ids);
        } else if (selection.includes(hitShape.id)) {
          ids = selection; // keep the whole selection (recorded)
        } else {
          ids = [hitShape.id]; // replace (recorded, mainstream)
          ctx.select(ids);
        }
        if (ids.length === 0) return; // toggled the last one off → no drag (recorded)
        const dragged = shapes.filter((s) => ids.includes(s.id));
        const box = selectionWorldBox(dragged);
        if (box === null) return; // unreachable (dragged non-empty); defensive
        gesture = {
          kind: "move",
          originX: event.x,
          originY: event.y,
          targets: collectTargets(shapes, ids),
          startBox: box,
          dispatched: false,
        };
        return;
      }

      // 3) Empty canvas → marquee (§2.1.3).
      gesture = { kind: "marquee", originX: event.x, originY: event.y, rect: null };
    },

    onPointerMove(event, ctx) {
      const g = gesture;
      if (g === null) return;
      switch (g.kind) {
        case "move": {
          if (g.targets.length === 0) return;
          let dx = event.x - g.originX;
          let dy = event.y - g.originY;
          const state = ctx.getState();
          if (state.view.snapEnabled) {
            // S2 caller contract (§2.1.2): candidate = the union box
            // translated by the RAW delta; targets exclude the dragged
            // shapes (own-box exclusion — the tool owns that filtering);
            // tolerance is screen-constant 6 px / zoom.
            const candidate: WorldBox = {
              x: g.startBox.x + dx,
              y: g.startBox.y + dy,
              width: g.startBox.width,
              height: g.startBox.height,
            };
            const draggedIds = new Set(g.targets.map((t) => t.id));
            const targets = state.document.shapes
              .filter((s) => !draggedIds.has(s.id))
              .map((s) => ({ id: s.id, box: shapeWorldBox(s) }));
            const toleranceUser = SNAP_TOLERANCE_PX / state.view.zoom;
            const snap = snapDelta(
              candidate,
              targets,
              state.document.canvas,
              toleranceUser,
            );
            dx += snap.dx;
            dy += snap.dy;
            ctx.setGestureOverlay({ snapGuides: snap.guides });
          } else {
            ctx.setGestureOverlay(null);
          }
          if (dx === 0 && dy === 0) return; // nothing to commit (a zero delta with guides is valid — S2)
          dispatchTransform(ctx, g.targets, translate(dx, dy));
          g.dispatched = true;
          break;
        }
        case "scale": {
          const sx = g.scaleX
            ? scaleFactor(g.edgeX, g.anchorX, event.x)
            : 1;
          const sy = g.scaleY
            ? scaleFactor(g.edgeY, g.anchorY, event.y)
            : 1;
          dispatchTransform(
            ctx,
            g.targets,
            scaleAround(g.anchorX, g.anchorY, sx, sy),
          );
          g.dispatched = true;
          break;
        }
        case "rotate": {
          const angle = Math.atan2(
            event.y - g.centerY,
            event.x - g.centerX,
          );
          let deltaDeg = ((angle - g.startAngle) * 180) / Math.PI;
          if (event.shift) {
            deltaDeg =
              Math.round(deltaDeg / ROTATE_SNAP_DEG) * ROTATE_SNAP_DEG;
          }
          dispatchTransform(
            ctx,
            g.targets,
            rotationAround(g.centerX, g.centerY, deltaDeg),
          );
          g.dispatched = true;
          break;
        }
        case "marquee": {
          g.rect = normalizeRect(g.originX, g.originY, event.x, event.y);
          ctx.setGestureOverlay({ marquee: g.rect });
          break;
        }
      }
    },

    onPointerUp(event, ctx) {
      const g = gesture;
      gesture = null;
      if (g === null) return;
      ctx.setGestureOverlay(null);
      if (g.kind === "marquee") {
        const state = ctx.getState();
        // Screen-constant click threshold (§2.1.3): user-space distance ×
        // zoom = screen px.
        const movedScreenPx =
          Math.hypot(event.x - g.originX, event.y - g.originY) *
          state.view.zoom;
        if (movedScreenPx < CLICK_THRESHOLD_PX) {
          // Plain click on empty canvas → deselect (the pre-P2 behavior,
          // §2.1.3).
          ctx.select([]);
          return;
        }
        // Marquee REPLACES the selection (§2.1.3 — shift+marquee replaces
        // too; plan-literal, recorded). A pointerup without any move still
        // has a band: normalize from the event coords.
        const band =
          g.rect ?? normalizeRect(g.originX, g.originY, event.x, event.y);
        ctx.select(shapesInRect(state.document.shapes, band));
        return;
      }
      // Transform gesture: close the coalescing window — the whole gesture
      // costs exactly ONE undo entry (S1 bus, §2.1.3).
      if (g.dispatched) ctx.endGesture();
    },

    onKeyDown(key, ctx) {
      if (key !== "Escape") return false;
      const g = gesture;
      if (g === null) {
        // No gesture: Escape deselects (§2 #13). Return false when there
        // is nothing to deselect so global bindings get their turn (§3.7).
        if (ctx.getState().selection.length === 0) return false;
        ctx.select([]);
        return true;
      }
      gesture = null;
      ctx.setGestureOverlay(null);
      if (g.kind === "marquee") return true; // nothing dispatched — discard only
      if (g.dispatched) {
        // Cancel = revert the coalesced transient entry: one undo step
        // restores the pre-gesture document (recorded: the entry was the
        // gesture's, so consuming it is the honest semantics).
        ctx.endGesture();
        ctx.undo();
      }
      return true;
    },
  };
}

/** Build the scale/rotate gesture from a handle hit (§3.5 order: handles first). */
function startHandleGesture(
  hit: Handle,
  box: WorldBox,
  event: ToolPointerEvent,
  shapes: readonly Shape[],
  selection: readonly string[],
): SelectGesture {
  const targets = collectTargets(shapes, selection);
  if (hit.id === "rotate") {
    const centerX = box.x + box.width / 2;
    const centerY = box.y + box.height / 2;
    return {
      kind: "rotate",
      centerX,
      centerY,
      startAngle: Math.atan2(event.y - centerY, event.x - centerX),
      targets,
      dispatched: false,
    };
  }
  const geo = scaleGeometryForHandle(hit.id, box);
  return {
    kind: "scale",
    anchorX: geo.anchorX,
    anchorY: geo.anchorY,
    edgeX: geo.edgeX,
    edgeY: geo.edgeY,
    scaleX: geo.scaleX,
    scaleY: geo.scaleY,
    targets,
    dispatched: false,
  };
}
