// Select-tool tests (step 6.8, stage S3; plan §3.5 + P2 §2.1.2/§2.1.3).
//
// Synthetic ToolPointerEvents against a REAL store — no DOM (the §7-S3
// proof bar: "synthetic-event tests against a real store (no DOM)").
// What these pin:
//   - the §3.5 pointerdown order: selection handles FIRST, then shapes,
//     then marquee on empty canvas;
//   - shift-toggle multi-select (§2.1.3) and the move/scale/rotate gesture
//     math (world-space composition, union-box anchors, relative rotation,
//     Shift 15° snap);
//   - marquee replace-vs-click semantics incl. the 3 px screen-constant
//     threshold;
//   - snap-aware drags under S2's caller contract: union-box candidate,
//     OWN-BOX EXCLUSION, 6 px / zoom tolerance, guides on the overlay;
//   - transient coalescing: one undo entry per gesture;
//   - Escape cancels gestures / deselects.
import { describe, expect, it } from "vitest";

import { createEditorStore, type EditorStoreFacade } from "../commands";
import {
  applyToPoint,
  mul,
  rotationAround,
  rotateDeg,
  scaleAround,
  translate,
} from "../geometry";
import {
  IDENTITY_MATRIX,
  createDefaultStyle,
  createShapeIdFactory,
  type EditorViewState,
  type LineShape,
  type Matrix6,
  type RectShape,
  type Shape,
} from "../model";
import { createToolContext } from "./registry";
import { createSelectTool } from "./select-tool";
import type {
  Tool,
  ToolContext,
  ToolGestureOverlay,
  ToolPointerEvent,
} from "./types";

// ---------------------------------------------------------------------------
// Harness — a real editor store + real ToolContext + a driven tool
// ---------------------------------------------------------------------------

function makeRect(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  transform: Matrix6 = IDENTITY_MATRIX,
): RectShape {
  return {
    id,
    kind: "rect",
    x,
    y,
    width,
    height,
    style: createDefaultStyle(),
    transform,
  };
}

function makeLine(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): LineShape {
  return {
    id,
    kind: "line",
    x1,
    y1,
    x2,
    y2,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  };
}

interface Harness {
  facade: EditorStoreFacade;
  ctx: ToolContext;
  tool: Tool;
  /** Every overlay the tool published, in order (null = cleared). */
  overlays: (ToolGestureOverlay | null)[];
  down(x: number, y: number, init?: Partial<ToolPointerEvent>): void;
  move(x: number, y: number, init?: Partial<ToolPointerEvent>): void;
  up(x: number, y: number, init?: Partial<ToolPointerEvent>): void;
  key(key: string): boolean | undefined;
}

function setup(opts: {
  tool?: Tool;
  shapes?: readonly Shape[];
  selection?: readonly string[];
  view?: Partial<EditorViewState>;
} = {}): Harness {
  const facade = createEditorStore();
  const { commands } = facade;
  for (const shape of opts.shapes ?? []) {
    commands.dispatch({ type: "add-shape", shape });
  }
  // Clean history for seeding: reset(doc) reinstalls the SAME (immutable)
  // document reference but clears both stacks — the seed add-shape entries
  // must not leak into canUndo/undo assertions below.
  if ((opts.shapes?.length ?? 0) > 0) {
    commands.reset(facade.store.getSnapshot().document);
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
  const tool = opts.tool ?? createSelectTool();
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

function shapeOf(h: Harness, id: string): Shape | undefined {
  return snap(h).document.shapes.find((s) => s.id === id);
}

function lastOverlay(h: Harness): ToolGestureOverlay | null | undefined {
  return h.overlays[h.overlays.length - 1];
}

// ---------------------------------------------------------------------------

describe("select tool — pointerdown selection rules (§3.5/§2.1.3)", () => {
  it("plain click on an unselected shape selects it (and commits nothing)", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 20, 20)] });
    h.down(10, 10);
    h.up(10, 10);
    expect(snap(h).selection).toEqual(["a"]);
    expect(snap(h).canUndo).toBe(false);
  });

  it("plain click on a selected shape keeps the WHOLE selection (recorded)", () => {
    const h = setup({
      shapes: [makeRect("a", 0, 0, 20, 20), makeRect("b", 100, 100, 20, 20)],
      selection: ["a", "b"],
    });
    h.down(10, 10);
    h.up(10, 10);
    expect(snap(h).selection).toEqual(["a", "b"]);
  });

  it("plain click on an unselected shape REPLACES the selection (recorded)", () => {
    const h = setup({
      shapes: [makeRect("a", 0, 0, 20, 20), makeRect("b", 100, 100, 20, 20)],
      selection: ["a"],
    });
    h.down(110, 110);
    h.up(110, 110);
    expect(snap(h).selection).toEqual(["b"]);
  });

  it("shift+pointerdown toggles membership — add, then remove", () => {
    const h = setup({
      shapes: [makeRect("a", 0, 0, 20, 20), makeRect("b", 100, 100, 20, 20)],
    });
    h.down(10, 10, { shift: true });
    h.up(10, 10);
    expect(snap(h).selection).toEqual(["a"]);
    h.down(110, 110, { shift: true });
    h.up(110, 110);
    expect(snap(h).selection).toEqual(["a", "b"]);
    h.down(10, 10, { shift: true });
    h.up(10, 10);
    expect(snap(h).selection).toEqual(["b"]);
  });

  it("shift-toggle that empties the selection starts no drag (recorded)", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 20, 20)] });
    h.down(10, 10, { shift: true });
    h.up(10, 10);
    expect(snap(h).selection).toEqual(["a"]);
    h.down(10, 10, { shift: true }); // toggles "a" off → empty selection
    expect(snap(h).selection).toEqual([]);
    h.move(80, 80); // no gesture is open
    h.up(80, 80);
    expect(shapeOf(h, "a")?.transform).toEqual(IDENTITY_MATRIX);
    expect(snap(h).canUndo).toBe(false);
  });

  it("non-primary buttons are ignored (recorded)", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 20, 20)] });
    h.down(10, 10, { button: 1 });
    h.move(80, 80);
    h.up(80, 80);
    expect(snap(h).selection).toEqual([]);
    expect(shapeOf(h, "a")?.transform).toEqual(IDENTITY_MATRIX);
  });
});

describe("select tool — move gesture (world-space translate, coalescing)", () => {
  it("composes the translate AFTER the shape's own transform (world-space)", () => {
    const rot = rotateDeg(45);
    // Snap off: this test pins the composition order, not the snap math
    // (the dedicated snap suite below covers it; the default view snaps ON).
    const h = setup({
      shapes: [makeRect("a", 0, 0, 20, 10, rot)],
      view: { snapEnabled: false },
    });
    // Grab the shape's local center (10, 5) — its world position:
    const [px, py] = applyToPoint(rot, 10, 5);
    const before = snap(h).document;
    h.down(px, py);
    h.move(px + 10, py);
    h.up(px + 10, py);
    const m = shapeOf(h, "a")?.transform;
    expect(m).toBeDefined();
    // mul(translate, base): the world translate applies after the rotation.
    const expected = mul(translate(10, 0), rot);
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
    }
    // The world origin moved by EXACTLY the delta — world-space proof.
    const [ox, oy] = applyToPoint(m ?? IDENTITY_MATRIX, 0, 0);
    expect(ox).toBeCloseTo(10, 9);
    expect(oy).toBeCloseTo(0, 9);
    // One undo entry restores the pre-gesture document by reference.
    h.facade.commands.undo();
    expect(snap(h).document).toBe(before);
  });

  it("transient moves coalesce: N pointermoves = ONE undo entry", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 50, 50)] });
    const before = snap(h).document;
    h.down(25, 25);
    h.move(30, 25);
    h.move(40, 25);
    h.move(55, 25);
    h.move(70, 25);
    h.move(80, 25);
    h.up(80, 25);
    expect(snap(h).canUndo).toBe(true);
    h.facade.commands.undo();
    expect(snap(h).document).toBe(before); // the whole gesture steps back at once
    expect(snap(h).canUndo).toBe(false);
  });

  it("two gestures cost two entries (independent undo steps)", () => {
    const h = setup({
      shapes: [makeRect("a", 0, 0, 20, 20), makeRect("b", 100, 0, 20, 20)],
    });
    const before = snap(h).document;
    h.down(10, 10);
    h.move(40, 10);
    h.up(40, 10);
    h.down(110, 10);
    h.move(140, 10);
    h.up(140, 10);
    h.facade.commands.undo();
    // Only the second gesture reverted; "a" keeps its move.
    expect(shapeOf(h, "a")?.transform).toEqual([1, 0, 0, 1, 30, 0]);
    expect(shapeOf(h, "b")?.transform).toEqual(IDENTITY_MATRIX);
    h.facade.commands.undo();
    expect(snap(h).document).toBe(before);
  });

  it("a zero-net-delta move dispatches nothing", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 50, 50)] });
    h.down(25, 25);
    h.move(25, 25);
    h.up(25, 25);
    expect(snap(h).canUndo).toBe(false);
    expect(shapeOf(h, "a")?.transform).toEqual(IDENTITY_MATRIX);
  });

  it("Escape cancels an in-flight move (reverts, clears the gesture)", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 50, 50)] });
    const before = snap(h).document;
    h.down(25, 25);
    h.move(55, 25); // dispatched
    expect(h.key("Escape")).toBe(true);
    expect(snap(h).document).toBe(before);
    expect(snap(h).canUndo).toBe(false);
    // The gesture is gone: further moves do nothing.
    h.move(200, 200);
    h.up(200, 200);
    expect(shapeOf(h, "a")?.transform).toEqual(IDENTITY_MATRIX);
  });

  it("Escape with no gesture deselects; false when there is nothing to deselect", () => {
    const h = setup({
      shapes: [makeRect("a", 0, 0, 20, 20)],
      selection: ["a"],
    });
    expect(h.key("Escape")).toBe(true);
    expect(snap(h).selection).toEqual([]);
    expect(h.key("Escape")).toBe(false); // nothing left — global bindings get their turn (§3.7)
  });
});

describe("select tool — marquee (§2.1.3)", () => {
  const three = () => [
    makeRect("a", 0, 0, 20, 20),
    makeRect("b", 100, 100, 20, 20),
    makeRect("c", 300, 300, 20, 20),
  ];

  it("REPLACES the selection with the intersecting shapes (document order)", () => {
    const h = setup({ shapes: three(), selection: ["c"] });
    h.down(-10, -10);
    h.move(150, 150);
    h.up(150, 150);
    expect(snap(h).selection).toEqual(["a", "b"]);
    expect(lastOverlay(h)).toBe(null); // rubber-band cleared on pointerup
  });

  it("counts INCLUSIVE touching (shapesInRect semantics through the tool)", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 20, 20)] });
    h.down(20, -10); // empty canvas; band's left edge touches "a" at x=20
    h.move(50, 50);
    h.up(50, 50);
    expect(snap(h).selection).toEqual(["a"]);
  });

  it("publishes the normalized rubber-band on the overlay while dragging", () => {
    const h = setup({ shapes: [] });
    h.down(60, 40);
    h.move(20, 90); // dragged up-left → band must normalize
    const overlay = lastOverlay(h);
    expect(overlay?.marquee).toEqual({ x: 20, y: 40, width: 40, height: 50 });
    h.up(20, 90);
  });

  it("pointerup within 3 px of pointerdown is a click → deselect, even when the band crosses a shape", () => {
    // "a" spans x 48..58; the down point (47, 50) is EMPTY canvas, and a
    // 2-user-unit drag band (47..49, 50) geometrically crosses "a" — but
    // 2 px < the 3 px threshold, so the CLICK path must run (selection
    // stays empty) instead of the marquee path (which would select "a").
    const h = setup({ shapes: [makeRect("a", 48, 48, 10, 10)] });
    h.down(47, 50);
    h.up(49, 50);
    expect(snap(h).selection).toEqual([]);
  });

  it("a drag beyond 3 px is a real marquee", () => {
    const h = setup({ shapes: [makeRect("a", 48, 48, 10, 10)] });
    h.down(47, 50);
    h.up(60, 50); // 13 px > 3
    expect(snap(h).selection).toEqual(["a"]);
  });

  it("the threshold is SCREEN-CONSTANT: at zoom 4 a 1-user-unit drag (4 px) marquee-selects", () => {
    // Same 1-unit drag that is a CLICK at zoom 1 (previous tests) becomes
    // a marquee at zoom 4, where the threshold is 3/4 = 0.75 user units.
    const h = setup({
      shapes: [makeRect("a", 48, 48, 10, 10)],
      view: { zoom: 4 },
    });
    h.down(47, 50);
    h.up(48, 50); // band touches "a" inclusively
    expect(snap(h).selection).toEqual(["a"]);
  });

  it("at zoom 4 a 0.5-user-unit drag (2 px) is still a click → deselect", () => {
    const h = setup({
      shapes: [makeRect("a", 48, 48, 10, 10)],
      selection: ["a"],
      view: { zoom: 4 },
    });
    // At zoom 4 the handle radius is 2 — (47, 50) is 3.16 units from the
    // "w" handle (48, 53), so no handle hit; empty-canvas click path.
    h.down(47, 50);
    h.up(47.5, 50);
    expect(snap(h).selection).toEqual([]);
  });

  it("shift+marquee ALSO replaces (plan-literal, recorded)", () => {
    const h = setup({ shapes: three(), selection: ["c"] });
    h.down(-10, -10, { shift: true });
    h.move(150, 150, { shift: true });
    h.up(150, 150, { shift: true });
    expect(snap(h).selection).toEqual(["a", "b"]);
  });

  it("Escape on a marquee discards it without touching the selection", () => {
    const h = setup({ shapes: three(), selection: ["c"] });
    h.down(-10, -10);
    h.move(150, 150);
    expect(h.key("Escape")).toBe(true);
    expect(snap(h).selection).toEqual(["c"]);
    expect(lastOverlay(h)).toBe(null);
  });
});

describe("select tool — scale handles (§3.5, union-box anchored)", () => {
  it("se scales about the OPPOSITE (nw) corner of the union box", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 100, 50)], selection: ["a"] });
    const before = snap(h).document;
    h.down(100, 50); // exactly on "se"
    h.move(200, 100); // sx = 200/100 = 2, sy = 100/50 = 2
    h.up(200, 100);
    const m = shapeOf(h, "a")?.transform;
    const expected = scaleAround(0, 0, 2, 2);
    expect(m).toBeDefined();
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
    }
    h.facade.commands.undo();
    expect(snap(h).document).toBe(before); // one undo entry for the gesture
  });

  it("nw scales about se — negative-span factors are sign-correct", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 100, 50)], selection: ["a"] });
    h.down(0, 0); // "nw"
    h.move(-50, -25); // sx = (−50−100)/(0−100) = 1.5, sy = 1.5
    h.up(-50, -25);
    const expected = scaleAround(100, 50, 1.5, 1.5);
    const m = shapeOf(h, "a")?.transform;
    expect(m).toBeDefined();
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
    }
    // The anchor stays fixed.
    expectPointNear(applyToPoint(m ?? IDENTITY_MATRIX, 100, 50), 100, 50);
  });

  it("edge handles scale ONE axis only (e → x)", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 100, 50)], selection: ["a"] });
    h.down(100, 25); // "e"
    h.move(150, 25);
    h.up(150, 25);
    const m = shapeOf(h, "a")?.transform;
    expect(m).toBeDefined();
    expect(m?.[0]).toBeCloseTo(1.5, 9); // sx
    expect(m?.[3]).toBeCloseTo(1, 9); // sy fixed
    expect(m?.[4]).toBeCloseTo(0, 9);
    expect(m?.[5]).toBeCloseTo(0, 9);
  });

  it("a zero-extent axis does not scale (horizontal line's y)", () => {
    // The line's world box is (0, 0, 100, 0). At (100, 0) three handles
    // tie (ne/e/se — the earlier array entry wins, S2 contract); all three
    // anchor y at the degenerate span, so the assertion is tie-independent.
    const h = setup({ shapes: [makeLine("l", 0, 0, 100, 0)], selection: ["l"] });
    h.down(100, 0);
    h.move(200, 40);
    h.up(200, 40);
    const m = shapeOf(h, "l")?.transform;
    expect(m).toBeDefined();
    expect(m?.[0]).toBeCloseTo(2, 9); // sx = 200/100
    expect(m?.[3]).toBeCloseTo(1, 9); // sy: span 0 → 1 (no division by zero)
    expect(m?.[4]).toBeCloseTo(0, 9);
    expect(m?.[5]).toBeCloseTo(0, 9);
  });

  it("handles hit-test BEFORE shapes (corner point is on both)", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 100, 50)], selection: ["a"] });
    h.down(0, 0); // "nw" handle AND the rect's corner
    h.move(-50, -25);
    h.up(-50, -25);
    // Scale gesture (anchor se, factors 1.5) — NOT a translate gesture.
    const expected = scaleAround(100, 50, 1.5, 1.5);
    const m = shapeOf(h, "a")?.transform;
    expect(m).toBeDefined();
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
    }
  });

  it("multi-select scales about the UNION box; members ride the matrix", () => {
    const h = setup({
      shapes: [
        makeRect("a", 0, 0, 50, 50),
        makeRect("b", 100, 0, 50, 50),
      ],
      selection: ["a", "b"],
    });
    const before = snap(h).document;
    h.down(150, 50); // union (0,0,150,50) → "se"
    h.move(300, 100); // sx = 300/150 = 2, sy = 100/50 = 2
    h.up(300, 100);
    const expected = scaleAround(0, 0, 2, 2);
    for (const id of ["a", "b"]) {
      const m = shapeOf(h, id)?.transform;
      expect(m).toBeDefined();
      for (let i = 0; i < 6; i += 1) {
        expect(m?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
      }
    }
    h.facade.commands.undo();
    expect(snap(h).document).toBe(before); // one entry for both shapes
  });

  it("handle grab radius is SCREEN-CONSTANT (1/zoom)", () => {
    const events = (zoom: number) => {
      const h = setup({
        shapes: [makeRect("a", 0, 0, 100, 50)],
        selection: ["a"],
        view: { zoom },
      });
      // 5 user units from "se" (100, 50): inside the radius-8 grab at
      // zoom 1, outside the radius-4 grab at zoom 2.
      h.down(105, 50);
      h.move(205, 100);
      h.up(205, 100);
      return h;
    };
    const atZoom1 = events(1);
    const m1 = shapeOf(atZoom1, "a")?.transform;
    const expected = scaleAround(0, 0, 2.05, 2); // (205−0)/100, (100−0)/50
    expect(m1).toBeDefined();
    for (let i = 0; i < 6; i += 1) {
      expect(m1?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
    }
    const atZoom2 = events(2);
    // Missed the handle → (105, 50) is off the shape → marquee path; the
    // band (105,50)–(205,100) does not intersect the shape → nothing selected.
    expect(shapeOf(atZoom2, "a")?.transform).toEqual(IDENTITY_MATRIX);
    expect(snap(atZoom2).selection).toEqual([]);
  });
});

describe("select tool — rotate handle (§3.5)", () => {
  it("applies the RELATIVE angle delta about the union-box center", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 100, 50)], selection: ["a"] });
    const before = snap(h).document;
    // Center (50, 25); rotate handle at (50, −24) → startAngle = −90°.
    h.down(50, -24);
    // Drag to angle 0° (point right of center) → Δ = +90°.
    h.move(99, 25);
    h.up(99, 25);
    const expected = rotationAround(50, 25, 90);
    const m = shapeOf(h, "a")?.transform;
    expect(m).toBeDefined();
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
    }
    // Corner semantics: local (0, 0) sweeps to (75, −25) under 90° CW about (50, 25).
    expectPointNear(applyToPoint(m ?? IDENTITY_MATRIX, 0, 0), 75, -25);
    h.facade.commands.undo();
    expect(snap(h).document).toBe(before);
  });

  it("Shift snaps the rotation to 15° (40° → 45°)", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 100, 50)], selection: ["a"] });
    h.down(50, -24, { shift: true });
    // Point at −50° from the center → Δ = −50 − (−90) = 40° → snaps to 45°.
    const rad = (-50 * Math.PI) / 180;
    const px = 50 + 49 * Math.cos(rad);
    const py = 25 + 49 * Math.sin(rad);
    h.move(px, py, { shift: true });
    h.up(px, py, { shift: true });
    const snapped = rotationAround(50, 25, 45);
    const raw = rotationAround(50, 25, 40);
    const m = shapeOf(h, "a")?.transform;
    expect(m).toBeDefined();
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(snapped[i] ?? 0, 9);
    }
    // And it is NOT the raw 40° (the snap really applied).
    expect(m?.[0]).not.toBeCloseTo(raw[0] ?? 0, 6);
  });

  it("a rotate grab without movement commits nothing", () => {
    const h = setup({ shapes: [makeRect("a", 0, 0, 100, 50)], selection: ["a"] });
    h.down(50, -24);
    h.up(50, -24);
    expect(snap(h).canUndo).toBe(false);
    expect(shapeOf(h, "a")?.transform).toEqual(IDENTITY_MATRIX);
  });

  it("the rotate-handle offset is SCREEN-CONSTANT (1/zoom)", () => {
    // At zoom 2 the handle sits 12 user units above the box top; at zoom 1
    // it sits 24 — so (50, −12) is a handle hit at zoom 2 and empty canvas
    // (→ marquee path) at zoom 1.
    const atZoom2 = setup({
      shapes: [makeRect("a", 0, 0, 100, 50)],
      selection: ["a"],
      view: { zoom: 2 },
    });
    atZoom2.down(50, -12); // exactly on the zoom-2 rotate handle
    atZoom2.move(87, 25); // angle 0° vs start −90° → +90°
    atZoom2.up(87, 25);
    const expected = rotationAround(50, 25, 90);
    const m = shapeOf(atZoom2, "a")?.transform;
    expect(m).toBeDefined();
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
    }

    const atZoom1 = setup({
      shapes: [makeRect("a", 0, 0, 100, 50)],
      selection: ["a"],
      view: { zoom: 1 },
    });
    atZoom1.down(50, -12); // 12 units from the zoom-1 handle (50, −24) > radius 8 → miss
    atZoom1.move(87, 25);
    atZoom1.up(87, 25);
    expect(shapeOf(atZoom1, "a")?.transform).toEqual(IDENTITY_MATRIX);
  });
});

describe("select tool — rotated gizmo (TODO 6.14b)", () => {
  // rect 0,0 → 100,50 rotated 90° about its center (50, 25): the world AABB
  // becomes {25, −25, 50, 100} and the rotate handle orbits to (124, 25)
  // (center + 49 to the RIGHT — the canonical above-the-top position at
  // distance height/2 + offset = 25 + 24 = 49, rotated 90° CW).
  const rotated90 = rotationAround(50, 25, 90);

  it("the rotate handle hit-tests at its ORBITED position; the drag stays relative", () => {
    const h = setup({
      shapes: [makeRect("a", 0, 0, 100, 50, rotated90)],
      selection: ["a"],
    });
    // Grab the orbited handle (NOT the old axis-aligned spot above the box).
    h.down(124, 25);
    // Drag to angle +90° about the center (point below it): startAngle was
    // 0° (handle sits right of center) → delta +90° on top of the existing
    // 90° rotation.
    h.move(50, 74);
    h.up(50, 74);
    const expected = mul(rotationAround(50, 25, 90), rotated90);
    const m = shapeOf(h, "a")?.transform;
    expect(m).toBeDefined();
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(expected[i] ?? 0, 9);
    }
  });

  it("the pre-6.14b axis-aligned handle spot no longer grabs (it is empty canvas now)", () => {
    const h = setup({
      shapes: [makeRect("a", 0, 0, 100, 50, rotated90)],
      selection: ["a"],
    });
    // (50, −49) was the handle position before the fix — 24 units from the
    // nearest resize handle (> radius 8) and outside the shape → marquee.
    h.down(50, -49);
    h.up(50, -49); // a no-move up = the §2.1.3 plain click → deselect
    expect(shapeOf(h, "a")?.transform).toEqual(rotated90);
    expect(snap(h).selection).toEqual([]);
  });
});

describe("select tool — snap-aware drags (S2 caller contract, §2.1.2)", () => {
  const pair = () => [
    makeRect("a", 100, 100, 50, 50),
    makeRect("b", 200, 100, 50, 50),
  ];

  it("edge snap corrects the delta and publishes guides on the overlay", () => {
    const h = setup({ shapes: pair(), selection: ["a"] });
    const before = snap(h).document;
    h.down(125, 125); // "a" center — far from every handle
    h.move(172, 125); // raw dx = 47 → candidate right edge 197, 3 from "b" (≤ 6)
    const overlay = lastOverlay(h); // read DURING the drag — pointerup clears it
    h.up(172, 125);
    // Corrected delta = 50: "a"'s right edge lands exactly on "b"'s left edge.
    expect(shapeOf(h, "a")?.transform).toEqual([1, 0, 0, 1, 50, 0]);
    expect(overlay?.snapGuides).toEqual([
      { axis: "x", pos: 200, targetId: "b" },
      { axis: "y", pos: 100, targetId: "b" }, // shared y → zero delta + guide (S2)
    ]);
    h.facade.commands.undo();
    expect(snap(h).document).toBe(before);
  });

  it("EXCLUDES the dragged shapes' own boxes (no self-snap)", () => {
    const h = setup({ shapes: pair(), selection: ["a"] });
    h.down(125, 125);
    // Raw dx = 3: "a"'s OWN start anchor (100) is 3 away from the candidate
    // start (103) — inside tolerance. If the tool forgot the exclusion,
    // self-snap would cancel the move (dx → 0). It must NOT: the raw 3
    // stands, and only the y guide (vs "b", shared y) is published.
    h.move(128, 125);
    const overlay = lastOverlay(h); // during the drag
    h.up(128, 125);
    expect(shapeOf(h, "a")?.transform).toEqual([1, 0, 0, 1, 3, 0]);
    expect(overlay?.snapGuides).toEqual([
      { axis: "y", pos: 100, targetId: "b" },
    ]);
  });

  it("snaps to CANVAS anchors when no shape target is in range", () => {
    const h = setup({ shapes: [makeRect("a", 0, 100, 50, 50)], selection: ["a"] });
    h.down(25, 125);
    // Raw dx = −2: candidate start −2 is 2 from the canvas x=0 edge (≤ 6)
    // → snapped back to 0 (zero delta + guide is valid, S2).
    h.move(23, 125);
    const overlay = lastOverlay(h); // during the drag
    h.up(23, 125);
    expect(shapeOf(h, "a")?.transform).toEqual(IDENTITY_MATRIX); // zero delta → no dispatch
    expect(snap(h).canUndo).toBe(false);
    expect(overlay?.snapGuides).toEqual([
      { axis: "x", pos: 0, targetId: "canvas" },
    ]);
  });

  it("tolerance is SCREEN-CONSTANT: 6 px / zoom (offset 4 snaps at 1, not at 2)", () => {
    const drag = (zoom: number) => {
      const h = setup({
        shapes: pair(),
        selection: ["a"],
        view: { zoom },
      });
      h.down(125, 125);
      // Candidate right edge 196 → offset 4 to "b" (200).
      h.move(171, 125);
      const overlay = lastOverlay(h); // during the drag
      h.up(171, 125);
      return { h, overlay };
    };
    const atZoom1 = drag(1); // tolerance 6 → 4 snaps → dx = 50
    expect(shapeOf(atZoom1.h, "a")?.transform).toEqual([1, 0, 0, 1, 50, 0]);
    expect(atZoom1.overlay?.snapGuides?.some((g) => g.axis === "x")).toBe(true);

    const atZoom2 = drag(2); // tolerance 3 → 4 does NOT snap → dx stays 46
    expect(shapeOf(atZoom2.h, "a")?.transform).toEqual([1, 0, 0, 1, 46, 0]);
    expect(atZoom2.overlay?.snapGuides?.some((g) => g.axis === "x")).toBe(false);
  });

  it("snapEnabled=false → no correction, no guides (overlay null)", () => {
    const h = setup({
      shapes: pair(),
      selection: ["a"],
      view: { snapEnabled: false },
    });
    h.down(125, 125);
    h.move(171, 125); // would snap at default (snap ON) settings
    h.up(171, 125);
    expect(shapeOf(h, "a")?.transform).toEqual([1, 0, 0, 1, 46, 0]);
    expect(lastOverlay(h)).toBe(null);
  });

  it("multi-select snaps the UNION box as one; members ride the same delta", () => {
    const h = setup({
      shapes: [
        makeRect("a", 100, 100, 50, 50),
        makeRect("b", 120, 100, 50, 50),
        makeRect("c", 300, 100, 50, 50),
      ],
      selection: ["a", "b"],
    });
    const before = snap(h).document;
    h.down(110, 110); // inside "a" (selected) → whole-selection drag
    h.move(157, 110); // raw dx = 47; union (100..170) + 47 → 147..217; "c" at 300 far → no x snap
    h.up(157, 110);
    for (const id of ["a", "b"]) {
      expect(shapeOf(h, id)?.transform).toEqual([1, 0, 0, 1, 47, 0]);
    }
    expect(shapeOf(h, "c")?.transform).toEqual(IDENTITY_MATRIX);
    h.facade.commands.undo();
    expect(snap(h).document).toBe(before); // one entry moves the union back
  });
});

// ---------------------------------------------------------------------------

function expectPointNear(
  p: readonly [number, number],
  x: number,
  y: number,
): void {
  expect(p[0]).toBeCloseTo(x, 9);
  expect(p[1]).toBeCloseTo(y, 9);
}
