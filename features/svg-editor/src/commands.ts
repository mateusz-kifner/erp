// The command bus — the ONLY mutation path into the editor state (step 6.8,
// stage S1; design: docs/svg-editor-plan.md §3.4 + §3.6).
//
// Two layers live here:
//
//   1. PURE REDUCERS — `applyCommand(doc, cmd) → doc`. Immutable, exported
//      for unit tests without any store (§3.6). Every command that targets
//      shapes is all-or-nothing on ids: an unknown id rejects the WHOLE
//      command (same document reference back), so a gesture can never leave
//      the selection half-mutated (§2.1.3 atomicity). Commands whose result
//      is reference-equal to the input document are no-ops — the bus then
//      skips the stack push AND the commit (no empty undo entries, §2.1.5).
//
//   2. THE BUS — `createEditorStore(initial?)`, the editor facade over the
//      version-cached store (./external-store). Undo/redo are DOCUMENT
//      snapshots (cap 100, §3.6): the stacks live inside the bus, outside
//      the snapshot, so the snapshot stays plain serializable data and only
//      the canUndo/canRedo flags ride along for the UI. Selection/tool/view
//      changes are NOT undoable (§3.6, §2.1.1). Transient dispatches coalesce
//      into ONE undo entry per gesture (§2.1.3, see endGesture).
//
// The facade returns the READ side of the store only (`ExternalStore` —
// getSnapshot/getServerSnapshot/subscribe): the write side is structurally
// unreachable, which is what makes "commands are the only mutation path"
// a compile-time-and-runtime fact, not a convention. No React, no DOM, no
// SVG.js — pure TS, zero runtime deps (hexagonal rules, §3.1).

import {
  createExternalStore,
  type ExternalStore,
  type StoreListener,
} from "./external-store";
import { unrotatedMatrix } from "./geometry";
import {
  CANVAS_MAX_SIZE,
  CANVAS_MIN_SIZE,
  clampZoom,
  createDefaultDocument,
  createDefaultView,
  createInitialState,
  normalizeCanvasAngle,
  sameCanvasBackground,
  type CanvasBackground,
  type EditorDocument,
  type EditorState,
  type EditorViewState,
  type Matrix6,
  type Shape,
  type ShapeGeometryPatch,
  type Style,
} from "./model";

// ---------------------------------------------------------------------------
// Commands (§3.6 — the exact union; new variants are additive)
// ---------------------------------------------------------------------------

/** Z-order actions of the `reorder-shapes` command (§2.1.5). */
export type ReorderAction = "to-front" | "to-back" | "forward" | "backward";

export type EditorCommand =
  | { type: "add-shape"; shape: Shape }
  | {
      /**
       * TODO 6.14d: the ATOMIC batch append — the context menu's Duplicate
       * and Paste land here (one dispatch = ONE undo entry per menu action,
       * §2.1.3's atomicity applied to batches). Same duplicate-id invariant
       * as `add-shape`, batched: an id colliding with the document OR within
       * the batch rejects the WHOLE command (all-or-nothing). Appends in the
       * given order (top of the z-order — Inkscape's "on top of the
       * original" duplicate placement).
       */
      type: "add-shapes";
      shapes: readonly Shape[];
    }
  | {
      type: "update-shape-geometry";
      id: string;
      geometry: ShapeGeometryPatch;
    }
  | {
      /**
       * P2 (§2.1.3): replaces the pre-P2 single-shape variant — one dispatch
       * moves/scales/rotates the WHOLE selection atomically (all-or-nothing
       * on ids), so single-shape gestures and 50-shape marquee drags share
       * uniform undo semantics.
       */
      type: "transform-shapes";
      changes: readonly { id: string; matrix: Matrix6 }[];
    }
  | {
      type: "set-style";
      ids: readonly string[];
      /** May carry fillOpacity/strokeOpacity (§2.1.6) — no new command needed. */
      patch: Partial<Style>;
    }
  | { type: "delete-shapes"; ids: readonly string[] }
  | {
      /** P2 (§2.1.5): boundary no-ops return the same doc and skip the stack push. */
      type: "reorder-shapes";
      action: ReorderAction;
      ids: readonly string[];
    }
  | { type: "set-canvas-size"; width: number; height: number }
  | {
      /**
       * Canvas background paint (TODO 6.14a, extended 6.14f); null clears it
       * back to no-fill. The payload is the discriminated union (color /
       * gradient / image) — a plain legacy color string is NOT accepted here;
       * callers normalize at their boundary (persistence.decodeDraft does for
       * stored drafts).
       */
      type: "set-canvas-background";
      background: CanvasBackground | null;
    }
  | {
      /**
       * TODO 6.14b: zero the rotation of the selected shapes — each target
       * is un-rotated about its OWN world-box center (geometry.ts
       * `unrotatedMatrix`), so every shape keeps its place while its
       * rotation reads 0 (scale/skew survive). Same all-or-nothing id rule
       * as `transform-shapes`; rotation-free targets make the command a
       * no-op (same document reference — no empty undo entries).
       */
      type: "reset-rotation";
      ids: readonly string[];
    };

/** Undo stack cap — recorded in §3.6 ("cap 100"). */
export const UNDO_STACK_LIMIT = 100;

// ---------------------------------------------------------------------------
// Pure reducers (§3.6 — the undoable unit, testable without any store)
// ---------------------------------------------------------------------------

/** Element-wise Matrix6 comparison (composition math itself lands in S2's geometry.ts). */
function matricesEqual(a: Matrix6, b: Matrix6): boolean {
  for (let i = 0; i < 6; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/** The style fields `set-style` may patch (whitelist — junk keys are ignored). */
const STYLE_KEYS: readonly (keyof Style)[] = [
  "fill",
  "stroke",
  "strokeWidth",
  "fillOpacity",
  "strokeOpacity",
];

/**
 * Merge a geometry patch into a shape. Only keys the shape already carries
 * are applied (a kind-confused patch can never inject foreign fields), and
 * keys whose value is `===` identical are skipped so a no-op patch keeps the
 * same shape reference (no empty undo entries). Recorded: `points` compares
 * by reference — element-wise deep equality is not v1 behavior.
 */
function applyGeometryPatch(
  shape: Shape,
  patch: ShapeGeometryPatch,
): Shape {
  const source = shape as unknown as Record<string, unknown>;
  let updated: Record<string, unknown> | null = null;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (!Object.hasOwn(source, key)) continue;
    if (source[key] === value) continue;
    if (updated === null) updated = { ...source };
    updated[key] = value;
  }
  if (updated === null) return shape;
  return updated as unknown as Shape;
}

/** Apply a style patch to one shape; same reference back when nothing changed. */
function applyStylePatch(style: Style, patch: Partial<Style>): Style {
  let updated: Style | null = null;
  for (const key of STYLE_KEYS) {
    const value = patch[key];
    if (value === undefined) continue;
    if (style[key] === value) continue;
    if (updated === null) updated = { ...style };
    (updated as unknown as Record<string, unknown>)[key] = value;
  }
  return updated ?? style;
}

/** Clamp a canvas dimension; non-finite values keep the current one (recorded). */
function clampCanvasSize(value: number, current: number): number {
  if (!Number.isFinite(value)) return current;
  return Math.min(Math.max(value, CANVAS_MIN_SIZE), CANVAS_MAX_SIZE);
}

/**
 * The document reducer — `EditorCommand` in, new `EditorDocument` out.
 * Returns the SAME reference when the command is a no-op (unknown ids,
 * identical values, boundary reorder), which is the bus's signal to skip
 * the undo-stack push and the commit. Never mutates its input.
 */
export function applyCommand(
  doc: EditorDocument,
  cmd: EditorCommand,
): EditorDocument {
  switch (cmd.type) {
    case "add-shape": {
      // Duplicate ids would corrupt the selection/hit-test invariants —
      // refuse instead of corrupting (recorded; the id factory makes this
      // unreachable through normal tool traffic).
      if (doc.shapes.some((s) => s.id === cmd.shape.id)) return doc;
      return { ...doc, shapes: [...doc.shapes, cmd.shape] };
    }

    case "add-shapes": {
      // TODO 6.14d — atomic batch append (Duplicate/Paste). Empty batch is
      // a no-op; the add-shape duplicate-id invariant, batched: a collision
      // with the document OR within the batch rejects the WHOLE command.
      if (cmd.shapes.length === 0) return doc;
      const alive = new Set(doc.shapes.map((s) => s.id));
      const incoming = new Set<string>();
      for (const shape of cmd.shapes) {
        if (alive.has(shape.id) || incoming.has(shape.id)) return doc;
        incoming.add(shape.id);
      }
      return { ...doc, shapes: [...doc.shapes, ...cmd.shapes] };
    }

    case "update-shape-geometry": {
      const shape = doc.shapes.find((s) => s.id === cmd.id);
      if (!shape) return doc; // unknown id — no-op
      const updated = applyGeometryPatch(shape, cmd.geometry);
      if (updated === shape) return doc; // nothing applicable / nothing changed
      return {
        ...doc,
        shapes: doc.shapes.map((s) => (s.id === cmd.id ? updated : s)),
      };
    }

    case "transform-shapes": {
      if (cmd.changes.length === 0) return doc;
      const byId = new Map(cmd.changes.map((c) => [c.id, c.matrix]));
      // All-or-nothing (§2.1.3): any unknown id rejects the whole command.
      for (const id of byId.keys()) {
        if (!doc.shapes.some((s) => s.id === id)) return doc;
      }
      let changed = false;
      const shapes = doc.shapes.map((s) => {
        const matrix = byId.get(s.id);
        if (matrix === undefined) return s;
        if (matricesEqual(s.transform, matrix)) return s;
        changed = true;
        return { ...s, transform: matrix };
      });
      if (!changed) return doc; // every matrix already identical — no-op
      return { ...doc, shapes };
    }

    case "reset-rotation": {
      // TODO 6.14b — zero the rotation of the targets, in place.
      if (cmd.ids.length === 0) return doc;
      const targets = new Set(cmd.ids);
      // All-or-nothing on ids (same rule as transform-shapes — recorded).
      for (const id of targets) {
        if (!doc.shapes.some((s) => s.id === id)) return doc;
      }
      let changed = false;
      const shapes = doc.shapes.map((s) => {
        if (!targets.has(s.id)) return s;
        const matrix = unrotatedMatrix(s);
        if (matricesEqual(s.transform, matrix)) return s;
        changed = true;
        return { ...s, transform: matrix };
      });
      if (!changed) return doc; // nothing was rotated — no-op
      return { ...doc, shapes };
    }

    case "set-style": {
      if (cmd.ids.length === 0) return doc;
      const targets = new Set(cmd.ids);
      // All-or-nothing on ids (same rule as transform-shapes — recorded).
      for (const id of targets) {
        if (!doc.shapes.some((s) => s.id === id)) return doc;
      }
      let changed = false;
      const shapes = doc.shapes.map((s) => {
        if (!targets.has(s.id)) return s;
        const style = applyStylePatch(s.style, cmd.patch);
        if (style === s.style) return s;
        changed = true;
        return { ...s, style };
      });
      if (!changed) return doc;
      return { ...doc, shapes };
    }

    case "delete-shapes": {
      if (cmd.ids.length === 0) return doc;
      const doomed = new Set(cmd.ids);
      // Removal is naturally tolerant: unknown ids are simply ignored.
      const shapes = doc.shapes.filter((s) => !doomed.has(s.id));
      if (shapes.length === doc.shapes.length) return doc;
      return { ...doc, shapes };
    }

    case "reorder-shapes": {
      if (cmd.ids.length === 0) return doc;
      // Unknown ids are ignored (tolerant, like delete); if NOTHING targets
      // a live shape the command is a no-op.
      const targets = new Set(
        cmd.ids.filter((id) => doc.shapes.some((s) => s.id === id)),
      );
      if (targets.size === 0) return doc;
      const isTarget = (s: Shape): boolean => targets.has(s.id);

      let shapes: Shape[];
      if (cmd.action === "to-front") {
        // Relative order of the moved shapes is preserved (§2.1.5).
        shapes = [
          ...doc.shapes.filter((s) => !isTarget(s)),
          ...doc.shapes.filter(isTarget),
        ];
      } else if (cmd.action === "to-back") {
        shapes = [
          ...doc.shapes.filter(isTarget),
          ...doc.shapes.filter((s) => !isTarget(s)),
        ];
      } else if (cmd.action === "forward") {
        // Walk top-down: each target swaps with the single non-target above
        // it, so a CONTIGUOUS selection moves up as one unit and isolated
        // targets each move exactly one step (§2.1.5 multi-select rule).
        shapes = doc.shapes.slice();
        for (let i = shapes.length - 2; i >= 0; i -= 1) {
          const current = shapes[i];
          const above = shapes[i + 1];
          if (current === undefined || above === undefined) continue;
          if (isTarget(current) && !isTarget(above)) {
            shapes[i] = above;
            shapes[i + 1] = current;
          }
        }
      } else {
        // "backward" — the mirror walk, bottom-up.
        shapes = doc.shapes.slice();
        for (let i = 1; i < shapes.length; i += 1) {
          const current = shapes[i];
          const below = shapes[i - 1];
          if (current === undefined || below === undefined) continue;
          if (isTarget(current) && !isTarget(below)) {
            shapes[i] = below;
            shapes[i - 1] = current;
          }
        }
      }

      // Boundary no-ops (e.g. "to-front" on the top shape) reconstruct the
      // identical order → same reference → the bus skips the stack push.
      const identical =
        shapes.length === doc.shapes.length &&
        shapes.every((s, i) => s === doc.shapes[i]);
      if (identical) return doc;
      return { ...doc, shapes };
    }

    case "set-canvas-size": {
      const width = clampCanvasSize(cmd.width, doc.canvas.width);
      const height = clampCanvasSize(cmd.height, doc.canvas.height);
      if (width === doc.canvas.width && height === doc.canvas.height) {
        return doc;
      }
      // Spread the canvas record: a size change must NOT drop the background
      // paint (TODO 6.14a — reconstructing {width,height} would silently
      // clear it).
      return { ...doc, canvas: { ...doc.canvas, width, height } };
    }

    case "set-canvas-background": {
      // Absent and null are the SAME state (model.ts: no-fill) — compare
      // through the default so clearing an absent background is a no-op.
      const current = doc.canvas.background ?? null;
      // Normalize the incoming paint for storage: a gradient's angle folds
      // into [0, 360) (360° ≡ 0°, so a scrub that lands on 360 then 0 does
      // not stack an empty entry). Non-gradient variants are returned as-is
      // by the identity below.
      const next =
        cmd.background !== null && cmd.background.kind === "gradient"
          ? {
              ...cmd.background,
              angle: normalizeCanvasAngle(cmd.background.angle),
            }
          : cmd.background;
      // Deep equality (sameCanvasBackground): a freshly-built identical
      // gradient/image object must NOT stack an empty undo entry.
      if (sameCanvasBackground(current, next)) return doc;
      return { ...doc, canvas: { ...doc.canvas, background: next } };
    }
  }
}

// ---------------------------------------------------------------------------
// The bus — createEditorStore (§3.4)
// ---------------------------------------------------------------------------

/**
 * The editor's mutation API — the ONLY way in (hexagonal rule, decision 6).
 * Everything except dispatch/undo/redo/reset is view-level and NOT undoable
 * (§3.6: selection/tool/view changes stay out of the document stack).
 */
export interface EditorCommands {
  /**
   * Model mutations — undoable (§3.6). `transient: true` marks gesture
   * traffic: the first transient of a gesture pushes the pre-gesture
   * document as its ONE pending entry, later transients replace the pending
   * state instead of stacking (§2.1.3 — one undo entry per gesture).
   */
  dispatch(cmd: EditorCommand, opts?: { transient?: boolean }): void;
  /** Finalizes the open transient gesture (pointerup). No-op when none is open. */
  endGesture(): void;
  /** Replace the selection (filters ids to live shapes). NOT undoable. */
  select(ids: readonly string[]): void;
  /** Switch the active tool. NOT undoable. */
  setTool(id: string): void;
  /**
   * Patch the view state (zoom clamped to [0.1, 8], pan unbounded, §2.1.1).
   * NOT undoable, NOT persisted. Non-finite numeric patches are ignored.
   */
  setView(patch: Partial<EditorViewState>): void;
  /** Restore the previous document snapshot (prunes selection to live ids). */
  undo(): void;
  /** Re-apply the last undone document snapshot. */
  redo(): void;
  /**
   * "New canvas" (no arg → default document), imported-file load, or draft
   * restore (P2 §2.1.4). Clears both stacks and the selection and resets
   * the view (§2.1.1); the active tool is KEPT (recorded — switching tools
   * on a new canvas would yank the user out of what they were drawing with).
   */
  reset(doc?: EditorDocument): void;
}

/**
 * The facade result: the store's READ side (`ExternalStore` — the trio
 * `useSyncExternalStore` consumes) plus the commands. The write side is
 * deliberately not exposed: consumers CANNOT bypass the bus, so "commands
 * are the only mutation path" holds by construction (recorded S1 judgment
 * — the plan's §3.4 signature types the store as `ExternalStore<EditorState>`,
 * the read-side interface, exactly).
 */
export interface EditorStoreFacade {
  store: ExternalStore<EditorState>;
  commands: EditorCommands;
}

export function createEditorStore(initial?: EditorDocument): EditorStoreFacade {
  const inner = createExternalStore(createInitialState(initial));

  // Read-only projection of the writeable store — frozen, trio only.
  const store: ExternalStore<EditorState> = Object.freeze({
    getSnapshot: () => inner.getSnapshot(),
    getServerSnapshot: () => inner.getServerSnapshot(),
    subscribe: (listener: StoreListener) => inner.subscribe(listener),
  });

  const undoStack: EditorDocument[] = [];
  const redoStack: EditorDocument[] = [];
  // Transient-gesture window (§2.1.3/§3.6): the pre-gesture document of the
  // ONE concurrent gesture (v1 is single-pointer — recorded). null = closed.
  // The lifecycle is implicit: the first transient dispatch opens it,
  // endGesture() closes it — the plan's authoritative interface (§3.4) has
  // no beginGesture, and the §2.1.3 "gesture id" phrasing is implemented as
  // this single slot.
  let gesturePreDoc: EditorDocument | null = null;

  function pushUndo(doc: EditorDocument): void {
    undoStack.push(doc);
    // Cap 100 (§3.6): the OLDEST snapshot is dropped, never the newest.
    if (undoStack.length > UNDO_STACK_LIMIT) undoStack.shift();
  }

  /** Selection invariant: dead ids never survive a document commit (§2.1.3). */
  function pruneSelection(
    selection: readonly string[],
    doc: EditorDocument,
  ): readonly string[] {
    const alive = new Set(doc.shapes.map((s) => s.id));
    const next = selection.filter((id) => alive.has(id));
    return next.length === selection.length ? selection : next;
  }

  /** One commit = one new snapshot version = one synchronous notify (§3.4). */
  function commitDocument(next: EditorDocument): void {
    inner.set((s) => ({
      ...s,
      document: next,
      selection: pruneSelection(s.selection, next),
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
    }));
  }

  const commands: EditorCommands = {
    dispatch(cmd, opts) {
      const current = inner.getSnapshot();
      const next = applyCommand(current.document, cmd);
      if (next === current.document) return; // reducer no-op — no entry, no commit
      const transient = opts?.transient === true;
      if (transient) {
        if (gesturePreDoc === null) {
          // First transient of the gesture: the pre-gesture document becomes
          // THE one pending undo entry. Later transients replace the pending
          // state instead of stacking (§2.1.3).
          gesturePreDoc = current.document;
          pushUndo(current.document);
        }
        // else: gesture already open — the entry is on the stack; just move.
      } else {
        pushUndo(current.document);
      }
      // Any effective mutation starts a new history branch.
      redoStack.length = 0;
      commitDocument(next);
    },

    endGesture() {
      // Finalizes the gesture window (pointerup): the next transient starts
      // a fresh gesture. The pending entry ALWAYS stands — the plan's
      // recorded rule is literal: "one undo entry per gesture for every
      // transform" (§2.1.3). Dragging a shape back to where it started
      // leaves one entry whose undo restores the deep-equal pre-gesture
      // document (recorded judgment: a drop-unchanged refinement was
      // considered and rejected — reference identity cannot detect it after
      // intermediate commits, and mainstream editors keep the step too).
      gesturePreDoc = null;
    },

    select(ids) {
      const current = inner.getSnapshot();
      const alive = new Set(current.document.shapes.map((s) => s.id));
      const next = ids.filter((id) => alive.has(id));
      const prev = current.selection;
      const identical =
        next.length === prev.length && next.every((id, i) => id === prev[i]);
      if (identical) return; // no version bump, no notify
      inner.set((s) => ({ ...s, selection: next }));
    },

    setTool(id) {
      if (inner.getSnapshot().activeToolId === id) return;
      inner.set((s) => ({ ...s, activeToolId: id }));
    },

    setView(patch) {
      const view = inner.getSnapshot().view;
      let next: EditorViewState = view;
      if (
        patch.zoom !== undefined &&
        Number.isFinite(patch.zoom) &&
        clampZoom(patch.zoom) !== view.zoom
      ) {
        next = { ...next, zoom: clampZoom(patch.zoom) };
      }
      if (
        patch.panX !== undefined &&
        Number.isFinite(patch.panX) &&
        patch.panX !== view.panX
      ) {
        next = { ...next, panX: patch.panX }; // pan unbounded (§2.1.1)
      }
      if (
        patch.panY !== undefined &&
        Number.isFinite(patch.panY) &&
        patch.panY !== view.panY
      ) {
        next = { ...next, panY: patch.panY };
      }
      if (patch.showGrid !== undefined && patch.showGrid !== view.showGrid) {
        next = { ...next, showGrid: patch.showGrid };
      }
      if (
        patch.showCheckerboard !== undefined &&
        patch.showCheckerboard !== view.showCheckerboard
      ) {
        next = { ...next, showCheckerboard: patch.showCheckerboard };
      }
      if (
        patch.snapEnabled !== undefined &&
        patch.snapEnabled !== view.snapEnabled
      ) {
        next = { ...next, snapEnabled: patch.snapEnabled };
      }
      if (
        patch.gridSize !== undefined &&
        Number.isFinite(patch.gridSize) &&
        patch.gridSize !== view.gridSize
      ) {
        next = { ...next, gridSize: patch.gridSize };
      }
      if (next === view) return; // nothing changed — no commit
      // View is view-level: never touches the undo stacks (§2.1.1/§3.6).
      inner.set((s) => ({ ...s, view: next }));
    },

    undo() {
      const entry = undoStack.pop();
      if (entry === undefined) return; // stack empty — nothing to undo
      // Undo/redo finalize any open gesture; the pending entry (if any)
      // simply stands on the stack (recorded degenerate-case behavior).
      gesturePreDoc = null;
      const current = inner.getSnapshot();
      redoStack.push(current.document);
      commitDocument(entry);
    },

    redo() {
      const entry = redoStack.pop();
      if (entry === undefined) return;
      gesturePreDoc = null;
      const current = inner.getSnapshot();
      pushUndo(current.document);
      commitDocument(entry);
    },

    reset(doc) {
      const nextDoc = doc ?? createDefaultDocument();
      undoStack.length = 0;
      redoStack.length = 0;
      gesturePreDoc = null;
      inner.set((s) => ({
        ...s,
        document: nextDoc,
        selection: [],
        // The view resets WITH the document: view state is never persisted
        // (§2.1.1) and a stale zoom/pan on a different file is worse than
        // a reset (the plan's recorded rationale).
        view: createDefaultView(),
        canUndo: false,
        canRedo: false,
      }));
      // activeToolId intentionally kept (see EditorCommands.reset doc).
    },
  };

  return { store, commands };
}