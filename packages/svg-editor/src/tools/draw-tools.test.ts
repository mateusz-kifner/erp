// Creation-tool tests (step 6.8, stage S3; plan §3.5 + adjudications
// #5/#6/#7). Synthetic ToolPointerEvents against a REAL store — no DOM.
// What these pin: each creation tool's gesture → command sequence
// end-to-end through the bus (draft in tool scope → `add-shape` on
// pointerup), the Shift constraints (square / perfect circle / axis-locked
// line, read PER EVENT), the degenerate-draft discard, the overlay chrome
// lifecycle (draft in, null out), Escape-cancel, id reservation, and
// "stays on the tool" (§3.5).
import { describe, expect, it } from "vitest";

import { createEditorStore, type EditorStoreFacade } from "../commands";
import {
  IDENTITY_MATRIX,
  createDefaultStyle,
  createShapeIdFactory,
  type EditorViewState,
  type EllipseShape,
  type LineShape,
  type RectShape,
  type Shape,
} from "../model";
import { createRectTool, createEllipseTool, createLineTool } from "./draw-tools";
import { createToolContext } from "./registry";
import type { Tool, ToolContext, ToolGestureOverlay, ToolPointerEvent } from "./types";

// ---------------------------------------------------------------------------
// Harness (same shape as select-tool.test.ts — each file stays standalone)
// ---------------------------------------------------------------------------

interface Harness {
  facade: EditorStoreFacade;
  ctx: ToolContext;
  tool: Tool;
  overlays: (ToolGestureOverlay | null)[];
  down(x: number, y: number, init?: Partial<ToolPointerEvent>): void;
  move(x: number, y: number, init?: Partial<ToolPointerEvent>): void;
  up(x: number, y: number, init?: Partial<ToolPointerEvent>): void;
  key(key: string): boolean | undefined;
}

function setup(opts: {
  tool: Tool;
  shapes?: readonly Shape[];
  selection?: readonly string[];
  view?: Partial<EditorViewState>;
}): Harness {
  const facade = createEditorStore();
  const { commands } = facade;
  for (const shape of opts.shapes ?? []) {
    commands.dispatch({ type: "add-shape", shape });
  }
  if (opts.selection) commands.select(opts.selection);
  if (opts.view) commands.setView(opts.view);
  const overlays: (ToolGestureOverlay | null)[] = [];
  const nextId = createShapeIdFactory();
  const ctx = createToolContext(
    facade,
    () => nextId(),
    (o) => overlays.push(o),
  );
  const tool = opts.tool;
  const event = (
    x: number,
    y: number,
    init?: Partial<ToolPointerEvent>,
  ): ToolPointerEvent => ({
    x,
    y,
    button: 0,
    shift: false,
    alt: false,
    ...init,
  });
  return {
    facade,
    ctx,
    tool,
    overlays,
    down: (x, y, init) => tool.onPointerDown?.(event(x, y, init), ctx),
    move: (x, y, init) => tool.onPointerMove?.(event(x, y, init), ctx),
    up: (x, y, init) => tool.onPointerUp?.(event(x, y, init), ctx),
    key: (k) => tool.onKeyDown?.(k, ctx),
  };
}

function snap(h: Harness) {
  return h.facade.store.getSnapshot();
}

function shapesOf(h: Harness): readonly Shape[] {
  return snap(h).document.shapes;
}

function lastOverlay(h: Harness): ToolGestureOverlay | null | undefined {
  return h.overlays[h.overlays.length - 1];
}

function draftOf(overlay: ToolGestureOverlay | null | undefined): Shape | undefined {
  return overlay?.draftShape;
}

// ---------------------------------------------------------------------------

describe("rect tool (§3.5, #5)", () => {
  it("drag → draft overlay → add-shape end-to-end through the bus", () => {
    const h = setup({ tool: createRectTool() });
    h.down(10, 10);
    h.move(60, 40);
    h.up(60, 40);
    const shape = shapesOf(h)[0];
    expect(shape?.kind).toBe("rect");
    const rect = shape as RectShape;
    expect(rect.id).toBe("s1"); // the instance id factory
    expect(rect.x).toBe(10);
    expect(rect.y).toBe(10);
    expect(rect.width).toBe(50);
    expect(rect.height).toBe(30);
    expect(rect.style).toEqual(createDefaultStyle()); // S1's recorded defaults
    expect(rect.transform).toEqual(IDENTITY_MATRIX);
    expect(snap(h).selection).toEqual(["s1"]); // the new shape starts selected (recorded)
    expect(snap(h).canUndo).toBe(true); // ONE undo entry
    h.facade.commands.undo();
    expect(shapesOf(h)).toHaveLength(0);
    expect(snap(h).selection).toEqual([]); // undo prunes the dead id
  });

  it("normalizes a negative drag (up-left)", () => {
    const h = setup({ tool: createRectTool() });
    h.down(60, 40);
    h.move(10, 10);
    h.up(10, 10);
    const rect = shapesOf(h)[0] as RectShape;
    expect(rect.x).toBe(10);
    expect(rect.y).toBe(10);
    expect(rect.width).toBe(50);
    expect(rect.height).toBe(30);
  });

  it("Shift constrains to a square — both drag directions", () => {
    const h = setup({ tool: createRectTool() });
    // Dominant extent wins, anchored at the origin, toward the drag.
    h.down(0, 0);
    h.move(80, 30, { shift: true });
    h.up(80, 30, { shift: true });
    const first = shapesOf(h)[0] as RectShape;
    expect(first.width).toBe(80);
    expect(first.height).toBe(80);
    expect(first.x).toBe(0);
    expect(first.y).toBe(0);
    // Negative-x drag: the square extends LEFT from the origin.
    h.down(100, 100);
    h.move(20, 140, { shift: true });
    h.up(20, 140, { shift: true });
    const second = shapesOf(h)[1] as RectShape;
    expect(second.width).toBe(80);
    expect(second.height).toBe(80);
    expect(second.x).toBe(20); // 100 − 80
    expect(second.y).toBe(100); // dy ≥ 0 → down from the origin
  });

  it("reads Shift PER EVENT (mid-gesture toggle works)", () => {
    const h = setup({ tool: createRectTool() });
    h.down(0, 0);
    h.move(50, 20); // no shift → 50×20 draft
    expect((draftOf(lastOverlay(h)) as RectShape).width).toBe(50);
    expect((draftOf(lastOverlay(h)) as RectShape).height).toBe(20);
    h.move(50, 20, { shift: true }); // shift now → square
    expect((draftOf(lastOverlay(h)) as RectShape).width).toBe(50);
    expect((draftOf(lastOverlay(h)) as RectShape).height).toBe(50);
    h.up(50, 20, { shift: true });
    expect((shapesOf(h)[0] as RectShape).width).toBe(50);
    expect((shapesOf(h)[0] as RectShape).height).toBe(50);
  });

  it("discards degenerate drafts: a click and a flat drag commit nothing", () => {
    const h = setup({ tool: createRectTool() });
    h.down(30, 30);
    h.up(30, 30); // zero extent → discarded
    h.down(0, 0);
    h.move(50, 0); // height 0 → discarded
    h.up(50, 0);
    expect(shapesOf(h)).toHaveLength(0);
    expect(snap(h).selection).toEqual([]); // the discard does not touch the selection
    expect(snap(h).canUndo).toBe(false);
    expect(lastOverlay(h)).toBe(null);
  });
});

describe("ellipse tool (§3.5, #6 — one ellipse tool, Shift = perfect circle)", () => {
  it("drag → bounding-box semantics end-to-end", () => {
    const h = setup({ tool: createEllipseTool() });
    h.down(10, 10);
    h.move(60, 40);
    h.up(60, 40);
    const ellipse = shapesOf(h)[0] as EllipseShape;
    expect(ellipse.kind).toBe("ellipse");
    expect(ellipse.cx).toBe(35); // the drag rect's midpoint
    expect(ellipse.cy).toBe(25);
    expect(ellipse.rx).toBe(25);
    expect(ellipse.ry).toBe(15);
    expect(snap(h).selection).toEqual([ellipse.id]);
  });

  it("Shift constrains to a perfect circle (dominant semi-extent)", () => {
    const h = setup({ tool: createEllipseTool() });
    h.down(0, 0);
    h.move(80, 30, { shift: true });
    h.up(80, 30, { shift: true });
    const ellipse = shapesOf(h)[0] as EllipseShape;
    expect(ellipse.rx).toBe(40);
    expect(ellipse.ry).toBe(40);
    expect(ellipse.cx).toBe(40); // center stays the drag midpoint
    expect(ellipse.cy).toBe(15);
  });

  it("discards a zero-radius draft (click)", () => {
    const h = setup({ tool: createEllipseTool() });
    h.down(20, 20);
    h.up(20, 20);
    expect(shapesOf(h)).toHaveLength(0);
    expect(snap(h).canUndo).toBe(false);
  });
});

describe("line tool (§3.5, #7)", () => {
  it("drag end-to-end through the bus", () => {
    const h = setup({ tool: createLineTool() });
    h.down(0, 0);
    h.move(30, 40);
    h.up(30, 40);
    const line = shapesOf(h)[0] as LineShape;
    expect(line.kind).toBe("line");
    expect(line.x1).toBe(0);
    expect(line.y1).toBe(0);
    expect(line.x2).toBe(30);
    expect(line.y2).toBe(40);
    expect(snap(h).selection).toEqual([line.id]);
  });

  it("drafts and commits a VISIBLE stroke (PC28 — stroke-none is invisible in every viewer)", () => {
    const h = setup({ tool: createLineTool() });
    h.down(0, 0);
    h.move(30, 40);
    // Mid-gesture: the draft chrome carries the stroke (the drag is visible).
    expect(h.overlays.at(-1)?.draftShape).toMatchObject({
      kind: "line",
      style: { stroke: "#000000" },
    });
    h.up(30, 40);
    const line = shapesOf(h)[0] as LineShape;
    expect(line.style.stroke).toBe("#000000");
    // The rest of the spec default style is untouched (line-only exception).
    expect(line.style.fill).toBe(createDefaultStyle().fill);
    expect(line.style.strokeWidth).toBe(createDefaultStyle().strokeWidth);
  });

  it("Shift axis-locks to the DOMINANT axis (plan's words, recorded)", () => {
    const h = setup({ tool: createLineTool() });
    // Horizontal dominant (|30| > |10|) → y locks to the origin's y.
    h.down(0, 0);
    h.move(30, 10, { shift: true });
    h.up(30, 10, { shift: true });
    const horizontal = shapesOf(h)[0] as LineShape;
    expect(horizontal.x2).toBe(30);
    expect(horizontal.y2).toBe(0);
    // Vertical dominant (|60| > |20|) → x locks.
    h.down(100, 100);
    h.move(120, 160, { shift: true });
    h.up(120, 160, { shift: true });
    const vertical = shapesOf(h)[1] as LineShape;
    expect(vertical.x2).toBe(100);
    expect(vertical.y2).toBe(160);
  });

  it("discards a zero-length line (click)", () => {
    const h = setup({ tool: createLineTool() });
    h.down(50, 50);
    h.up(50, 50);
    expect(shapesOf(h)).toHaveLength(0);
  });
});

describe("creation tools — shared gesture machine behaviors", () => {
  it("stays on the tool after committing (§3.5 — no auto-switch)", () => {
    const h = setup({ tool: createRectTool() });
    h.facade.commands.setTool("rect");
    h.down(0, 0);
    h.move(20, 20);
    h.up(20, 20);
    expect(shapesOf(h)).toHaveLength(1);
    expect(snap(h).activeToolId).toBe("rect");
  });

  it("draft overlay lifecycle: published during the gesture, cleared on pointerup", () => {
    const h = setup({ tool: createRectTool() });
    h.down(10, 10);
    expect(draftOf(lastOverlay(h))?.kind).toBe("rect"); // seeded draft
    h.move(60, 40);
    const draft = draftOf(lastOverlay(h)) as RectShape;
    expect(draft.x).toBe(10);
    expect(draft.width).toBe(50);
    expect(draft.height).toBe(30);
    h.up(60, 40);
    expect(lastOverlay(h)).toBe(null);
  });

  it("Escape cancels the in-flight draft (and only claims the key while drafting)", () => {
    const h = setup({ tool: createRectTool() });
    h.down(0, 0);
    h.move(50, 50);
    expect(h.key("Escape")).toBe(true);
    expect(shapesOf(h)).toHaveLength(0);
    expect(snap(h).selection).toEqual([]);
    expect(lastOverlay(h)).toBe(null);
    expect(h.key("Escape")).toBe(false); // no draft — global bindings get their turn
    // The cancelled draft did not poison the next gesture.
    h.down(0, 0);
    h.move(10, 10);
    h.up(10, 10);
    expect(shapesOf(h)).toHaveLength(1);
  });

  it("reserves the id at pointerdown — a discarded click burns it (recorded, harmless)", () => {
    const h = setup({ tool: createRectTool() });
    h.down(30, 30);
    h.up(30, 30); // discarded (degenerate) — id "s1" burned
    h.down(0, 0);
    h.move(10, 10);
    h.up(10, 10);
    expect((shapesOf(h)[0] as RectShape).id).toBe("s2");
  });

  it("non-primary buttons are ignored (recorded)", () => {
    const h = setup({ tool: createRectTool() });
    h.down(0, 0, { button: 2 });
    h.move(50, 50);
    h.up(50, 50);
    expect(shapesOf(h)).toHaveLength(0);
  });

  it("does not disturb the existing selection until commit", () => {
    const h = setup({
      tool: createRectTool(),
      shapes: [
        {
          id: "seed",
          kind: "rect",
          x: 0,
          y: 0,
          width: 20,
          height: 20,
          style: createDefaultStyle(),
          transform: IDENTITY_MATRIX,
        },
      ],
      selection: ["seed"],
    });
    h.down(200, 200);
    h.move(250, 250);
    expect(snap(h).selection).toEqual(["seed"]); // mid-gesture: untouched
    h.up(250, 250);
    expect(snap(h).selection).toEqual(["s1"]); // commit replaces with the new shape
    expect(shapesOf(h)).toHaveLength(2);
  });
});
