// The creation tools — rect, ellipse (Shift = perfect circle), line
// (step 6.8, stage S3; design: docs/svg-editor-plan.md §3.5 + adjudications
// #5/#6/#7).
//
// ONE shared gesture machine parameterized by kind (recorded: the three
// creation tools differ only in draft geometry + Shift-constraint rules, so
// they share the state machine and the commit path):
//   - pointerdown seeds the draft at the origin. The session-local id is
//     reserved HERE (§4.2 factory) — a cancelled/degenerate draft burns an
//     id, harmless because ids are opaque session-local (recorded).
//   - pointermove rebuilds the draft from origin → pointer; the Shift
//     constraint is read PER EVENT (toggling mid-gesture works — recorded).
//   - the draft lives in the tool's gesture scope and reaches the renderer
//     as transient overlay chrome (§3.5 — "the draft in-flight state lives
//     in the tool"; never in EditorState, never a pre-commit dispatch).
//   - pointerup commits via `add-shape` — ONE undo entry, undoable
//     uniformly through the S1 bus — and selects the new shape (recorded,
//     mainstream: the properties panel then shows it immediately). A
//     zero-extent draft is discarded (a click stamps nothing; an invisible
//     shape is document litter — recorded).
//   - the tool STAYS ACTIVE for repeated drawing (§3.5 — auto-switch to
//     select rejected as surprising).
//   - Escape cancels an in-flight draft.
//
// Shapes commit with DEFAULT_STYLE + identity transform (S1's recorded
// defaults — the SVG spec's initial presentation values); restyling is the
// properties panel's job (S8). PC28 exception: a LINE carries a visible
// stroke (LINE_DEFAULT_STROKE) — the spec's initial stroke value is `none`,
// and a stroke-less line renders NOTHING in any viewer: the line tool drew
// an invisible draft and committed an invisible shape (PC28 dev-run). The
// fill-first spec default stays right for rect/ellipse (their fill IS the
// shape); for a line the stroke IS the shape. Restyling is unchanged.
//
// Pure TS, no DOM: user-space coordinates only (CTM injected at the app
// boundary — §3.7/§8.15).

import {
  IDENTITY_MATRIX,
  createDefaultStyle,
  type Shape,
} from "../model";
import {
  ELLIPSE_TOOL_ID,
  LINE_TOOL_ID,
  RECT_TOOL_ID,
  type Tool,
  type ToolContext,
} from "./types";

type DraftKind = "rect" | "ellipse" | "line";

/**
 * PC28 — the line tool's committed stroke. The spec's initial stroke value
 * (`none`, in DEFAULT_STYLE) makes a line invisible in every viewer, canvas
 * included; the line's visible extent IS its stroke, so creation seeds one.
 * Rect/ellipse keep the fill-first spec default (their fill is the shape).
 */
const LINE_DEFAULT_STROKE = "#000000";

interface DraftState {
  readonly id: string;
  readonly originX: number;
  readonly originY: number;
}

/** Rebuild the draft shape from the gesture origin to (x, y), Shift-constrained. */
function buildShape(
  kind: DraftKind,
  draft: DraftState,
  x: number,
  y: number,
  shift: boolean,
): Shape {
  const dx = x - draft.originX;
  const dy = y - draft.originY;
  const style = createDefaultStyle();
  switch (kind) {
    case "rect": {
      let width = Math.abs(dx);
      let height = Math.abs(dy);
      let px = Math.min(draft.originX, x);
      let py = Math.min(draft.originY, y);
      if (shift) {
        // Square: the dominant extent wins, anchored at the origin and
        // extending toward the drag direction (recorded).
        const side = Math.max(width, height);
        width = side;
        height = side;
        px = dx < 0 ? draft.originX - side : draft.originX;
        py = dy < 0 ? draft.originY - side : draft.originY;
      }
      return {
        id: draft.id,
        kind: "rect",
        x: px,
        y: py,
        width,
        height,
        style,
        transform: IDENTITY_MATRIX,
      };
    }
    case "ellipse": {
      // Bounding-box semantics: the drag rect is the ellipse's bbox.
      const cx = draft.originX + dx / 2;
      const cy = draft.originY + dy / 2;
      let rx = Math.abs(dx) / 2;
      let ry = Math.abs(dy) / 2;
      if (shift) {
        // Perfect circle (#6): the dominant semi-extent, same center
        // (recorded).
        const r = Math.max(rx, ry);
        rx = r;
        ry = r;
      }
      return {
        id: draft.id,
        kind: "ellipse",
        cx,
        cy,
        rx,
        ry,
        style,
        transform: IDENTITY_MATRIX,
      };
    }
    case "line": {
      let x2 = x;
      let y2 = y;
      if (shift) {
        // Axis-locked (#7, plan's words): the DOMINANT axis wins — purely
        // horizontal or vertical (recorded; a 45°-increment variant is an
        // additive refinement, not v1).
        if (Math.abs(dx) >= Math.abs(dy)) {
          y2 = draft.originY;
        } else {
          x2 = draft.originX;
        }
      }
      return {
        id: draft.id,
        kind: "line",
        x1: draft.originX,
        y1: draft.originY,
        x2,
        y2,
        // PC28: a stroke-less line is invisible everywhere — seed the ink.
        style: { ...style, stroke: LINE_DEFAULT_STROKE },
        transform: IDENTITY_MATRIX,
      };
    }
  }
}

/** Zero-extent drafts are discarded at commit (recorded — see module header). */
function isDegenerate(shape: Shape): boolean {
  switch (shape.kind) {
    case "rect":
      return shape.width === 0 || shape.height === 0;
    case "ellipse":
      return shape.rx === 0 || shape.ry === 0;
    case "line":
      return shape.x1 === shape.x2 && shape.y1 === shape.y2;
    default:
      // The creation tools only ever produce the three kinds above.
      return false;
  }
}

function createDraftTool(kind: DraftKind, id: string, name: string): Tool {
  // The tool's gesture scope (§3.5): the in-flight draft.
  let draft: DraftState | null = null;

  function publishDraft(
    ctx: ToolContext,
    x: number,
    y: number,
    shift: boolean,
  ): void {
    if (draft === null) return;
    ctx.setGestureOverlay({
      draftShape: buildShape(kind, draft, x, y, shift),
    });
  }

  return {
    id,
    name,
    cursor: "crosshair",

    onPointerDown(event, ctx) {
      if (event.button !== 0) return; // primary only (recorded)
      // A second pointerdown mid-draft REPLACES the gesture (v1 is
      // single-pointer — recorded).
      draft = { id: ctx.nextShapeId(), originX: event.x, originY: event.y };
      publishDraft(ctx, event.x, event.y, event.shift);
    },

    onPointerMove(event, ctx) {
      publishDraft(ctx, event.x, event.y, event.shift);
    },

    onPointerUp(event, ctx) {
      const d = draft;
      draft = null;
      ctx.setGestureOverlay(null);
      if (d === null) return;
      const shape = buildShape(kind, d, event.x, event.y, event.shift);
      if (isDegenerate(shape)) return; // discard — nothing committed (recorded)
      ctx.dispatch({ type: "add-shape", shape });
      ctx.select([shape.id]);
      // Stays on the tool for repeated drawing (§3.5 — no setTool call).
    },

    onKeyDown(key, ctx) {
      if (key !== "Escape" || draft === null) return false;
      draft = null;
      ctx.setGestureOverlay(null);
      return true;
    },
  };
}

export function createRectTool(): Tool {
  return createDraftTool("rect", RECT_TOOL_ID, "Rectangle");
}

export function createEllipseTool(): Tool {
  return createDraftTool("ellipse", ELLIPSE_TOOL_ID, "Ellipse");
}

export function createLineTool(): Tool {
  return createDraftTool("line", LINE_TOOL_ID, "Line");
}
