// The tool registry (step 6.8, stage S3; design: docs/svg-editor-plan.md
// §3.5) — the architecture's headline extensibility seam (operator
// instruction #1, decision 5):
//
//   A new tool is ONE `registry.register({...})` call — zero core changes:
//   no switch statements, no UI edits (the toolbar maps `registry.list()`),
//   no store changes. That is the extensibility bar, made structural.
//
// This module also hosts the two wiring factories the tools need:
//   - `createToolContext` — builds the §3.5 ToolContext for one editor
//     instance (store read side + commands + the instance's id factory +
//     the gesture-overlay sink S6's SvgCanvas forwards to the renderer);
//   - `createDefaultToolRegistry` — select + rect + ellipse + line, the
//     four v1 tool families (§3.5).
//
// Pure TS, no DOM, zero runtime deps (hexagonal rules, §3.1).

import type { EditorStoreFacade } from "../commands";
import * as geometryApi from "../geometry";
import {
  createEllipseTool,
  createLineTool,
  createRectTool,
} from "./draw-tools";
import { createSelectTool } from "./select-tool";
import type { Tool, ToolContext, ToolGestureOverlay } from "./types";

/**
 * The registry (§3.5 signature: register/get/list). Insertion-ordered —
 * `list()` returns registration order, which is what the toolbar renders
 * (§5.2: "the tool list renders from registry.list() — the UI never
 * hardcodes tools").
 */
export class ToolRegistry {
  private readonly tools = new Map<string, Tool>();

  /**
   * Register a tool; returns its unregister function (§3.5: "plugins
   * compose"). Duplicate ids THROW (recorded judgment): a collision is a
   * plugin bug, and surfacing it at registration beats silently replacing
   * a built-in tool.
   */
  register(tool: Tool): () => void {
    if (this.tools.has(tool.id)) {
      throw new Error(`[svg-editor] tool "${tool.id}" is already registered`);
    }
    this.tools.set(tool.id, tool);
    let registered = true;
    return () => {
      if (!registered) return; // unregister is idempotent (recorded)
      registered = false;
      // Only remove if the entry is still THIS tool — a stale closure can
      // never delete a later registration.
      if (this.tools.get(tool.id) === tool) {
        this.tools.delete(tool.id);
      }
    };
  }

  get(id: string): Tool | undefined {
    return this.tools.get(id);
  }

  /** Registered tools in registration order. */
  list(): readonly Tool[] {
    return [...this.tools.values()];
  }
}

/**
 * Build the ToolContext for ONE editor instance (§3.5).
 *
 * - `facade` — the createEditorStore result (read-side store + commands);
 *   every mutation routes through the bus, so "commands are the only
 *   mutation path" holds for tools by construction.
 * - `nextShapeId` — the instance's session-local id factory (model.ts,
 *   §4.2); the creation tools reserve ids at pointerdown with it.
 * - `onGestureOverlay` — the host's sink for transient chrome (S6's
 *   SvgCanvas forwards it to the renderer's `syncOverlay`; §2.1.2/§3.5).
 *   Omitted → `setGestureOverlay` is a no-op (tools stay testable without
 *   a renderer).
 */
export function createToolContext(
  facade: EditorStoreFacade,
  nextShapeId: () => string,
  onGestureOverlay?: (overlay: ToolGestureOverlay | null) => void,
): ToolContext {
  const { store, commands } = facade;
  return {
    getState: () => store.getSnapshot(),
    dispatch: (cmd, opts) => commands.dispatch(cmd, opts),
    endGesture: () => commands.endGesture(),
    undo: () => commands.undo(),
    select: (ids) => commands.select(ids),
    setTool: (id) => commands.setTool(id),
    setGestureOverlay: (overlay) => onGestureOverlay?.(overlay),
    nextShapeId,
    geometry: geometryApi,
  };
}

/** The four v1 tool families in toolbar order: select, rect, ellipse, line (§3.5). */
export function createDefaultToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(createSelectTool());
  registry.register(createRectTool());
  registry.register(createEllipseTool());
  registry.register(createLineTool());
  return registry;
}

