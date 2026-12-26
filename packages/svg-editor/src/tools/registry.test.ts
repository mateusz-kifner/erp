// Tool registry + host-wiring tests (step 6.8, stage S3; plan §3.5).
//
// The §7-S3 proof bar lives here: "a synthetic test tool registers and
// works without core changes" — the architecture's headline
// extensibility seam (operator instruction #1, decision 5), proven
// end-to-end against a real store with synthetic events, no DOM.
import { describe, expect, it } from "vitest";

import { createEditorStore } from "../commands";
import {
  IDENTITY_MATRIX,
  SELECT_TOOL_ID,
  createDefaultStyle,
  createShapeIdFactory,
} from "../model";
import {
  ToolRegistry,
  createDefaultToolRegistry,
  createToolContext,
} from "./registry";
import type { Tool, ToolGestureOverlay, ToolPointerEvent } from "./types";

function makeTool(id: string, overrides: Partial<Tool> = {}): Tool {
  return { id, name: id, cursor: "default", ...overrides };
}

const EVENT: ToolPointerEvent = {
  x: 0,
  y: 0,
  button: 0,
  shift: false,
  alt: false,
};

describe("ToolRegistry (§3.5 — register/get/list)", () => {
  it("createDefaultToolRegistry wires the four v1 families in toolbar order", () => {
    const registry = createDefaultToolRegistry();
    expect(registry.list().map((t) => t.id)).toEqual([
      SELECT_TOOL_ID,
      "rect",
      "ellipse",
      "line",
    ]);
    expect(registry.list().map((t) => t.name)).toEqual([
      "Select",
      "Rectangle",
      "Ellipse",
      "Line",
    ]);
    expect(registry.list().map((t) => t.cursor)).toEqual([
      "default",
      "crosshair",
      "crosshair",
      "crosshair",
    ]);
    expect(registry.get("select")?.id).toBe(SELECT_TOOL_ID);
    expect(registry.get("nope")).toBeUndefined();
  });

  it("register/get/list round-trip; unregister removes and is idempotent", () => {
    const registry = new ToolRegistry();
    const tool = makeTool("t1");
    const unregister = registry.register(tool);
    expect(registry.get("t1")).toBe(tool);
    expect(registry.list()).toEqual([tool]);
    unregister();
    expect(registry.get("t1")).toBeUndefined();
    expect(registry.list()).toEqual([]);
    unregister(); // idempotent (recorded)
    expect(registry.list()).toEqual([]);
    // The id is free again after unregister.
    const again = makeTool("t1");
    registry.register(again);
    expect(registry.get("t1")).toBe(again);
  });

  it("duplicate registration throws — a collision is a plugin bug (recorded)", () => {
    const registry = new ToolRegistry();
    registry.register(makeTool("dup"));
    expect(() => registry.register(makeTool("dup"))).toThrow(
      /already registered/,
    );
    expect(registry.list()).toHaveLength(1); // the failed register changed nothing
  });

  it("two registries are independent instances", () => {
    const a = new ToolRegistry();
    const b = new ToolRegistry();
    a.register(makeTool("only-in-a"));
    expect(b.get("only-in-a")).toBeUndefined();
    expect(b.list()).toEqual([]);
  });
});

describe("the extensibility seam — a synthetic tool needs ZERO core changes", () => {
  it("registers onto the DEFAULT registry and works through the bus end-to-end", () => {
    // The proof: a tool that exists nowhere in the core dispatches through
    // the ToolContext and lands in a real store — register/get/dispatch/
    // select/nextShapeId all exercised by code core has never seen.
    const { store, commands } = createEditorStore();
    const nextId = createShapeIdFactory();
    const ctx = createToolContext({ store, commands }, () => nextId());
    const registry = createDefaultToolRegistry();

    const unregister = registry.register({
      id: "stamp",
      name: "Stamp",
      cursor: "crosshair",
      onPointerDown(_e, c) {
        const shape = {
          id: c.nextShapeId(),
          kind: "line" as const,
          x1: 0,
          y1: 0,
          x2: 5,
          y2: 5,
          style: createDefaultStyle(),
          transform: IDENTITY_MATRIX,
        };
        c.dispatch({ type: "add-shape", shape });
        c.select([shape.id]);
      },
    });

    const stamp = registry.get("stamp");
    expect(stamp).toBeDefined();
    stamp?.onPointerDown?.(EVENT, ctx);

    expect(store.getSnapshot().document.shapes).toHaveLength(1);
    expect(store.getSnapshot().document.shapes[0]?.id).toBe("s1");
    expect(store.getSnapshot().selection).toEqual(["s1"]);
    expect(store.getSnapshot().canUndo).toBe(true);
    // It coexists with the four built-ins...
    expect(registry.list()).toHaveLength(5);
    // ...and unregisters cleanly.
    unregister();
    expect(registry.list()).toHaveLength(4);
  });
});

describe("createToolContext — host wiring (§3.5)", () => {
  it("getState returns the live snapshot at event time", () => {
    const { store, commands } = createEditorStore();
    const ctx = createToolContext(
      { store, commands },
      createShapeIdFactory(),
    );
    expect(ctx.getState()).toBe(store.getSnapshot());
    commands.dispatch({ type: "set-canvas-size", width: 100, height: 100 });
    expect(ctx.getState().document.canvas).toEqual({ width: 100, height: 100 });
  });

  it("dispatch routes through the bus — undoable, transient opts pass through", () => {
    const { store, commands } = createEditorStore();
    const ctx = createToolContext(
      { store, commands },
      createShapeIdFactory(),
    );
    const shape = {
      id: "x1",
      kind: "rect" as const,
      x: 0,
      y: 0,
      width: 1,
      height: 1,
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    };
    ctx.dispatch({ type: "add-shape", shape });
    expect(store.getSnapshot().canUndo).toBe(true);
    const afterAdd = store.getSnapshot().document;
    // Transient ×2 + endGesture = ONE entry (S1 coalescing through the ctx).
    ctx.dispatch(
      { type: "update-shape-geometry", id: "x1", geometry: { x: 5 } },
      { transient: true },
    );
    ctx.dispatch(
      { type: "update-shape-geometry", id: "x1", geometry: { x: 9 } },
      { transient: true },
    );
    ctx.endGesture();
    ctx.undo();
    expect(store.getSnapshot().document).toBe(afterAdd); // both transients stepped back at once
  });

  it("select routes through the bus (dead ids filtered — S1 behavior)", () => {
    const { store, commands } = createEditorStore();
    const ctx = createToolContext(
      { store, commands },
      createShapeIdFactory(),
    );
    ctx.select(["ghost"]);
    expect(store.getSnapshot().selection).toEqual([]);
  });

  it("setTool and undo route through the bus", () => {
    const { store, commands } = createEditorStore();
    const ctx = createToolContext(
      { store, commands },
      createShapeIdFactory(),
    );
    ctx.setTool("rect");
    expect(store.getSnapshot().activeToolId).toBe("rect");
    commands.dispatch({ type: "set-canvas-size", width: 50, height: 50 });
    ctx.undo();
    expect(store.getSnapshot().document.canvas).toEqual({ width: 800, height: 600 });
  });

  it("nextShapeId is the instance's session-local factory", () => {
    const { store, commands } = createEditorStore();
    const ctx = createToolContext(
      { store, commands },
      createShapeIdFactory(),
    );
    expect(ctx.nextShapeId()).toBe("s1");
    expect(ctx.nextShapeId()).toBe("s2");
  });

  it("setGestureOverlay forwards to the sink; without a sink it is a no-op", () => {
    const { store, commands } = createEditorStore();
    const seen: (ToolGestureOverlay | null)[] = [];
    const ctx = createToolContext(
      { store, commands },
      createShapeIdFactory(),
      (o) => seen.push(o),
    );
    const overlay: ToolGestureOverlay = { snapGuides: [] };
    ctx.setGestureOverlay(overlay);
    ctx.setGestureOverlay(null);
    expect(seen).toEqual([overlay, null]);

    const noSink = createToolContext(
      { store, commands },
      createShapeIdFactory(),
    );
    expect(() => noSink.setGestureOverlay(overlay)).not.toThrow();
  });

  it("geometry exposes the pure helpers (§3.5)", () => {
    const { store, commands } = createEditorStore();
    const ctx = createToolContext(
      { store, commands },
      createShapeIdFactory(),
    );
    const shape = {
      id: "g1",
      kind: "rect" as const,
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    };
    commands.dispatch({ type: "add-shape", shape });
    expect(ctx.geometry.topmostAt([shape], 5, 5)?.id).toBe("g1");
    expect(ctx.geometry.topmostAt([shape], 50, 50)).toBeNull();
  });
});
