// Durable unit tests for the S1 command bus + editor store facade (step 6.8;
// plan §3.4/§3.6 + P2 §2.1.1/§2.1.3/§2.1.5). Pure TS, node env, offline.
//
// What these pin (the §7-S1 proof bar):
//   - the command bus is the ONLY mutation path — structurally: the facade
//     exposes the store's READ side only, so bypassing the bus is impossible;
//   - undo/redo = DOCUMENT snapshots (cap 100), document-only (selection/
//     tool/view changes never create entries), selection pruning on restore;
//   - transform-shapes over a multi-selection: atomic, one undo entry, and
//     rotation-correct matrix math through the bus;
//   - transient coalescing: a gesture costs exactly ONE undo entry;
//   - setView: zoom clamps, pan unbounded, partial merge, NOT undoable;
//   - reset semantics (new canvas / import / draft-restore entry point).
import { describe, expect, it, vi } from "vitest";

import { createEditorStore } from "./commands";
import {
  IDENTITY_MATRIX,
  createDefaultDocument,
  createDefaultStyle,
  createDefaultView,
  type EditorDocument,
  type Matrix6,
  type RectShape,
} from "./model";

// ---------------------------------------------------------------------------
// Local helpers (shape builders + the test-side matrix math; production
// geometry math lands in geometry.ts in stage S2)
// ---------------------------------------------------------------------------

function rect(id: string): RectShape {
  return {
    id,
    kind: "rect",
    x: 0,
    y: 0,
    width: 20,
    height: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  };
}

function translate(tx: number, ty: number): Matrix6 {
  return [1, 0, 0, 1, tx, ty];
}

function mul(a: Matrix6, b: Matrix6): Matrix6 {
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

function rotateDeg(deg: number): Matrix6 {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cos, sin, -sin, cos, 0, 0];
}

/** 90° rotation around (cx, cy): T(c)·R·T(−c). */
function rotate90Around(cx: number, cy: number): Matrix6 {
  return mul(translate(cx, cy), mul(rotateDeg(90), translate(-cx, -cy)));
}

function applyToPoint(m: Matrix6, x: number, y: number): readonly [number, number] {
  const [a, b, c, d, e, f] = m;
  return [a * x + c * y + e, b * x + d * y + f];
}

function docWith(...shapes: RectShape[]): EditorDocument {
  return { canvas: { width: 800, height: 600 }, shapes };
}

// ---------------------------------------------------------------------------

describe("createEditorStore — the command bus is the ONLY mutation path (structural)", () => {
  it("the facade exposes the store's READ side only — set/getListenerCount are unreachable", () => {
    const { store } = createEditorStore();
    // The writeable store keeps `set`; the facade's projection must NOT.
    // This is what makes "commands are the only mutation path" a fact of
    // the type surface and the runtime object, not a convention (§3.1).
    expect(Object.keys(store).sort()).toEqual([
      "getServerSnapshot",
      "getSnapshot",
      "subscribe",
    ]);
    expect("set" in store).toBe(false);
    expect((store as { set?: unknown }).set).toBeUndefined();
    expect((store as { getListenerCount?: unknown }).getListenerCount).toBeUndefined();
  });

  it("commands expose exactly the §3.4 interface (8 methods, nothing more)", () => {
    const { commands } = createEditorStore();
    expect(Object.keys(commands).sort()).toEqual([
      "dispatch",
      "endGesture",
      "redo",
      "reset",
      "select",
      "setTool",
      "setView",
      "undo",
    ]);
  });

  it("two facades are independent instances (no shared document or stacks)", () => {
    const a = createEditorStore();
    const b = createEditorStore();
    a.commands.dispatch({ type: "add-shape", shape: rect("s1") });
    expect(b.store.getSnapshot().document.shapes).toHaveLength(0);
    expect(b.store.getSnapshot().canUndo).toBe(false);
    expect(a.store.getSnapshot().document.shapes).toHaveLength(1);
  });
});

describe("createEditorStore — initial state + pinned server snapshot", () => {
  it("starts with the deterministic default snapshot (§1.2 SSR rule)", () => {
    const { store } = createEditorStore();
    const s = store.getSnapshot();
    expect(s.document).toEqual(createDefaultDocument());
    expect(s.selection).toEqual([]);
    expect(s.activeToolId).toBe("select");
    expect(s.view).toEqual(createDefaultView());
    expect(s.canUndo).toBe(false);
    expect(s.canRedo).toBe(false);
  });

  it("the server snapshot stays pinned across every kind of command activity", () => {
    const { store, commands } = createEditorStore();
    const server = store.getServerSnapshot();
    commands.dispatch({ type: "add-shape", shape: rect("s1") });
    commands.select(["s1"]);
    commands.setView({ zoom: 3 });
    commands.undo();
    commands.redo();
    commands.reset();
    expect(store.getServerSnapshot()).toBe(server);
    expect(server.document).toEqual(createDefaultDocument());
    expect(server.canUndo).toBe(false);
  });
});

describe("createEditorStore — undo/redo are document snapshots (§3.6)", () => {
  it("an effective dispatch commits once; undo restores; redo re-applies", () => {
    const { store, commands } = createEditorStore();
    const listener = vi.fn();
    store.subscribe(listener);

    commands.dispatch({ type: "add-shape", shape: rect("s1") });
    expect(listener).toHaveBeenCalledTimes(1); // one commit = one notify
    expect(store.getSnapshot().canUndo).toBe(true);
    const afterAdd = store.getSnapshot().document;
    expect(afterAdd.shapes).toHaveLength(1);

    commands.undo();
    expect(store.getSnapshot().document).toEqual(createDefaultDocument());
    expect(store.getSnapshot().canUndo).toBe(false);
    expect(store.getSnapshot().canRedo).toBe(true);

    commands.redo();
    expect(store.getSnapshot().document).toBe(afterAdd); // snapshot semantics: the SAME reference comes back
    expect(store.getSnapshot().canRedo).toBe(false);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("a new effective dispatch after undo truncates the redo branch", () => {
    const { store, commands } = createEditorStore();
    commands.dispatch({ type: "add-shape", shape: rect("s1") });
    commands.dispatch({ type: "add-shape", shape: rect("s2") });
    commands.undo(); // back to [s1]; redo holds the [s1, s2] document
    expect(store.getSnapshot().canRedo).toBe(true);
    commands.dispatch({ type: "add-shape", shape: rect("s3") });
    // New branch from the CURRENT document: [s1] + s3 = [s1, s3], and the
    // discarded [s1, s2] redo entry is gone.
    expect(store.getSnapshot().canRedo).toBe(false);
    expect(store.getSnapshot().document.shapes.map((s) => s.id)).toEqual(["s1", "s3"]);
    commands.undo();
    expect(store.getSnapshot().document.shapes.map((s) => s.id)).toEqual(["s1"]);
  });

  it("no-op dispatches touch nothing: no version, no notify, no stack entry", () => {
    const { store, commands } = createEditorStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    commands.dispatch({ type: "delete-shapes", ids: ["ghost"] });
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot().canUndo).toBe(false);
    commands.undo();
    expect(store.getSnapshot()).toBe(before); // the no-op left no entry behind
  });

  it("selection / tool / view changes are NOT undoable (§3.6, §2.1.1)", () => {
    const { store, commands } = createEditorStore();
    commands.dispatch({ type: "add-shape", shape: rect("s1") });

    commands.select(["s1"]);
    commands.setTool("rect");
    commands.setView({ zoom: 2.5, showGrid: true });
    // Still exactly ONE document entry — the view-level actions added none.
    expect(store.getSnapshot().canUndo).toBe(true);
    commands.undo();
    // The single undo steps straight back over the DOCUMENT to the empty
    // start — selection/tool/view consumed no stack entries.
    expect(store.getSnapshot().document).toEqual(createDefaultDocument());
    expect(store.getSnapshot().canUndo).toBe(false);
    // Non-document state survives the undo untouched (it is not undoable):
    expect(store.getSnapshot().activeToolId).toBe("rect");
    expect(store.getSnapshot().view.zoom).toBe(2.5);
  });

  it("the undo stack caps at 100 — the OLDEST snapshots drop, undo stops cleanly (§3.6)", () => {
    const { store, commands } = createEditorStore();
    for (let i = 1; i <= 105; i += 1) {
      commands.dispatch({ type: "add-shape", shape: rect(`s${i}`) });
    }
    expect(store.getSnapshot().document.shapes).toHaveLength(105);
    for (let i = 0; i < 100; i += 1) commands.undo();
    // 105 pushes capped at 100 → the first 5 pre-commands snapshots were
    // dropped → the deepest reachable state is AFTER command 5 (5 shapes).
    expect(store.getSnapshot().document.shapes).toHaveLength(5);
    expect(store.getSnapshot().canUndo).toBe(false);
    commands.undo(); // 101st undo — a clean no-op
    expect(store.getSnapshot().document.shapes).toHaveLength(5);
    expect(store.getSnapshot().canRedo).toBe(true);
  });

  it("undo prunes the selection to surviving ids; deleted ids are never resurrected into it", () => {
    const { store, commands } = createEditorStore();
    commands.dispatch({ type: "add-shape", shape: rect("s1") });
    commands.dispatch({ type: "add-shape", shape: rect("s2") });
    commands.select(["s1", "s2"]);
    commands.dispatch({ type: "delete-shapes", ids: ["s1"] });
    expect(store.getSnapshot().selection).toEqual(["s2"]); // pruned at the delete commit
    commands.undo();
    // The document came back with s1, but the selection only ever shrinks
    // through pruning — it is not re-populated by undo (§3.6 recorded rule).
    expect(store.getSnapshot().document.shapes.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(store.getSnapshot().selection).toEqual(["s2"]);
    const alive = new Set(store.getSnapshot().document.shapes.map((s) => s.id));
    for (const id of store.getSnapshot().selection) expect(alive.has(id)).toBe(true);
  });
});

describe("createEditorStore — transform-shapes over a multi-selection (§2.1.3)", () => {
  it("one dispatch moves the whole selection atomically — and undoes as ONE step", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1"), rect("s2")));
    const pre = store.getSnapshot().document;
    commands.dispatch({
      type: "transform-shapes",
      changes: [
        { id: "s1", matrix: translate(5, 7) },
        { id: "s2", matrix: translate(-3, 2) },
      ],
    });
    expect(store.getSnapshot().document.shapes[0]?.transform).toEqual(translate(5, 7));
    expect(store.getSnapshot().document.shapes[1]?.transform).toEqual(translate(-3, 2));
    commands.undo();
    expect(store.getSnapshot().document).toBe(pre); // one entry, whole selection restored
    expect(store.getSnapshot().canUndo).toBe(false);
  });

  it("rotation through the bus: the rect turns 90° around its center; undo restores identity", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1")));
    // rect 0,0 → 20,10: center (10, 5).
    commands.dispatch({
      type: "transform-shapes",
      changes: [{ id: "s1", matrix: rotate90Around(10, 5) }],
    });
    const m = store.getSnapshot().document.shapes[0]?.transform;
    expect(m).toBeDefined();
    const [fx, fy] = applyToPoint(m as Matrix6, 10, 5);
    expect(fx).toBeCloseTo(10, 9); // the rotation center is the fixed point…
    expect(fy).toBeCloseTo(5, 9);
    const [cx, cy] = applyToPoint(m as Matrix6, 0, 0);
    expect(cx).toBeCloseTo(15, 9); // …and the corner swept 90° around it.
    expect(cy).toBeCloseTo(-5, 9);
    commands.undo();
    expect(store.getSnapshot().document.shapes[0]?.transform).toEqual(IDENTITY_MATRIX);
  });

  it("an unknown id rejects the whole command through the bus (no partial move, no commit)", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1"), rect("s2")));
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    commands.dispatch({
      type: "transform-shapes",
      changes: [
        { id: "s1", matrix: translate(5, 7) },
        { id: "ghost", matrix: translate(1, 1) },
      ],
    });
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("createEditorStore — transient coalescing: one undo entry per gesture (§2.1.3)", () => {
  it("N transient dispatches + endGesture = exactly ONE undo entry restoring the pre-gesture document", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1")));
    const pre = store.getSnapshot().document;

    // A 5-step drag: each pointermove dispatches transiently.
    for (let i = 1; i <= 5; i += 1) {
      commands.dispatch(
        { type: "transform-shapes", changes: [{ id: "s1", matrix: translate(i, i * 2) }] },
        { transient: true },
      );
    }
    expect(store.getSnapshot().document.shapes[0]?.transform).toEqual(translate(5, 10));
    expect(store.getSnapshot().canUndo).toBe(true); // the gesture already has its one entry
    commands.endGesture();

    commands.undo(); // ONE undo — the whole gesture is one step
    expect(store.getSnapshot().document).toBe(pre);
    expect(store.getSnapshot().canUndo).toBe(false); // …and there was exactly one
  });

  it("transients inside a gesture never stack — undo lands on the pre-gesture document, not an intermediate", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1")));
    const pre = store.getSnapshot().document;
    commands.dispatch({ type: "transform-shapes", changes: [{ id: "s1", matrix: translate(1, 0) }] }, { transient: true });
    commands.dispatch({ type: "transform-shapes", changes: [{ id: "s1", matrix: translate(2, 0) }] }, { transient: true });
    commands.dispatch({ type: "transform-shapes", changes: [{ id: "s1", matrix: translate(3, 0) }] }, { transient: true });
    commands.undo();
    expect(store.getSnapshot().document).toBe(pre); // skipped all three intermediates
    expect(store.getSnapshot().canUndo).toBe(false);
  });

  it("a second gesture is a second entry (endGesture closes the window)", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1")));
    const pre = store.getSnapshot().document;
    commands.dispatch({ type: "transform-shapes", changes: [{ id: "s1", matrix: translate(1, 0) }] }, { transient: true });
    commands.endGesture();
    commands.dispatch({ type: "transform-shapes", changes: [{ id: "s1", matrix: translate(0, 1) }] }, { transient: true });
    commands.endGesture();
    commands.undo();
    expect(store.getSnapshot().document.shapes[0]?.transform).toEqual(translate(1, 0));
    expect(store.getSnapshot().canUndo).toBe(true);
    commands.undo();
    expect(store.getSnapshot().document).toBe(pre);
    expect(store.getSnapshot().canUndo).toBe(false);
  });

  it("dragging back to the START leaves the entry standing (recorded judgment — undo restores the deep-equal pre-gesture doc)", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1")));
    const pre = store.getSnapshot().document;
    commands.dispatch({ type: "transform-shapes", changes: [{ id: "s1", matrix: translate(5, 0) }] }, { transient: true });
    commands.dispatch({ type: "transform-shapes", changes: [{ id: "s1", matrix: IDENTITY_MATRIX }] }, { transient: true });
    commands.endGesture();
    commands.undo();
    // The plan's recorded rule is literal — "one undo entry per gesture for
    // every transform" (§2.1.3) — so the step remains even though the shape
    // ended where it started; the undo is visually a no-op but history stays
    // honest (mainstream editors behave the same way).
    expect(store.getSnapshot().document).toEqual(pre);
    expect(store.getSnapshot().canUndo).toBe(false);
  });

  it("endGesture with no open gesture is a no-op (no version, no notify)", () => {
    const { store, commands } = createEditorStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    commands.endGesture();
    commands.endGesture();
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("createEditorStore — setView (§2.1.1: view-level, NOT undoable, NOT persisted)", () => {
  it("clamps zoom to [0.1, 8] at both bounds", () => {
    const { store, commands } = createEditorStore();
    commands.setView({ zoom: 100 });
    expect(store.getSnapshot().view.zoom).toBe(8);
    commands.setView({ zoom: 0.001 });
    expect(store.getSnapshot().view.zoom).toBe(0.1);
    commands.setView({ zoom: 1.5 });
    expect(store.getSnapshot().view.zoom).toBe(1.5);
  });

  it("pan is unbounded", () => {
    const { store, commands } = createEditorStore();
    commands.setView({ panX: -5000, panY: 12345 });
    expect(store.getSnapshot().view).toMatchObject({ panX: -5000, panY: 12345 });
  });

  it("patches merge — untouched fields keep their values", () => {
    const { store, commands } = createEditorStore();
    const before = store.getSnapshot().view;
    commands.setView({ showGrid: true });
    const after = store.getSnapshot().view;
    expect(after.showGrid).toBe(true);
    expect(after.zoom).toBe(before.zoom);
    expect(after.snapEnabled).toBe(before.snapEnabled);
    expect(after.gridSize).toBe(before.gridSize);
    expect(after.panX).toBe(before.panX);
  });

  it("showCheckerboard toggles like showGrid — a view flag, not undoable (TODO 6.14a)", () => {
    const { store, commands } = createEditorStore();
    expect(store.getSnapshot().view.showCheckerboard).toBe(false);
    commands.setView({ showCheckerboard: true });
    expect(store.getSnapshot().view.showCheckerboard).toBe(true);
    // View changes never touch the undo stacks (§2.1.1/§3.6).
    expect(store.getSnapshot().canUndo).toBe(false);
    commands.undo();
    expect(store.getSnapshot().view.showCheckerboard).toBe(true);
  });

  it("non-finite numeric patches are ignored (no commit)", () => {
    const { store, commands } = createEditorStore();
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    commands.setView({ zoom: Number.NaN, panX: Number.POSITIVE_INFINITY });
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("an identical patch commits nothing (no spurious versions)", () => {
    const { store, commands } = createEditorStore();
    commands.setView({ zoom: 2 });
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    commands.setView({ zoom: 2 });
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("view changes never enter the undo stack — undo after zoom restores nothing", () => {
    const { store, commands } = createEditorStore();
    commands.dispatch({ type: "add-shape", shape: rect("s1") });
    commands.undo(); // stack empty again
    commands.setView({ zoom: 4 });
    expect(store.getSnapshot().view.zoom).toBe(4);
    expect(store.getSnapshot().canUndo).toBe(false);
    commands.undo(); // no-op
    expect(store.getSnapshot().view.zoom).toBe(4); // the zoom SURVIVES — it is not a document action
  });
});

describe("createEditorStore — select / setTool", () => {
  it("select filters ids to live shapes", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1")));
    commands.select(["s1", "ghost"]);
    expect(store.getSnapshot().selection).toEqual(["s1"]);
  });

  it("an identical selection commits nothing", () => {
    const { store, commands } = createEditorStore(docWith(rect("s1")));
    commands.select(["s1"]);
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    commands.select(["s1"]);
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("setTool switches the active tool; the same tool commits nothing", () => {
    const { store, commands } = createEditorStore();
    commands.setTool("rect");
    expect(store.getSnapshot().activeToolId).toBe("rect");
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    commands.setTool("rect");
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("createEditorStore — reset (new canvas / import load / draft restore)", () => {
  it("reset() returns the deterministic default document, clears stacks + selection, resets the view", () => {
    const { store, commands } = createEditorStore();
    commands.dispatch({ type: "add-shape", shape: rect("s1") });
    commands.select(["s1"]);
    commands.setView({ zoom: 3, panX: -50 });
    commands.reset();
    const s = store.getSnapshot();
    expect(s.document).toEqual(createDefaultDocument());
    expect(s.selection).toEqual([]);
    expect(s.view).toEqual(createDefaultView());
    expect(s.canUndo).toBe(false);
    expect(s.canRedo).toBe(false);
    commands.undo(); // nothing left to undo
    expect(s.view.zoom).toBe(1);
  });

  it("reset(doc) adopts an imported/restored document", () => {
    const { store, commands } = createEditorStore();
    const doc = docWith(rect("imported"));
    commands.reset(doc);
    expect(store.getSnapshot().document).toBe(doc);
  });

  it("the active tool SURVIVES reset (recorded judgment — a new canvas must not yank the user out of their drawing tool)", () => {
    const { store, commands } = createEditorStore();
    commands.setTool("rect");
    commands.reset();
    expect(store.getSnapshot().activeToolId).toBe("rect");
  });
});