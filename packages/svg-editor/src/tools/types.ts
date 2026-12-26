// Tool system types (step 6.8, stage S3; design: docs/svg-editor-plan.md
// §3.5 + the P2 additions §2.1.2/§2.1.3).
//
// The registry behind this seam is the architecture's headline
// extensibility promise (operator instruction #1, decision 5): a new tool
// is ONE `registry.register({...})` call — zero core changes, no switch
// statements, no store changes, no UI edits (the toolbar renders from
// `registry.list()`, §5.2).
//
// DOM-agnostic by construction: tools receive input-event-shaped pointers
// in USER space (the app boundary converts screen coords once per gesture
// via the injected CTM — §3.7/§8.15), so the whole gesture state machine
// is unit-testable offline with synthetic events against a real store.
// Nothing here (or in ./tools/*) imports React, touches the DOM, or uses
// SVG.js — zero runtime deps, pure TS.

import type * as geometryApi from "../geometry";
import type { EditorCommand } from "../commands";
import type { EditorState, Shape } from "../model";
import type { Guide } from "../snapping";
import type { WorldBox } from "../geometry";

// ---------------------------------------------------------------------------
// Tool ids
// ---------------------------------------------------------------------------
//
// The select tool's id already exists in model.ts (`SELECT_TOOL_ID =
// "select"`, S1); the three creation tools declare theirs here. The ids
// are plain strings the host stores in `activeToolId` — the registry is
// the only place they need to agree.

export const RECT_TOOL_ID = "rect";
export const ELLIPSE_TOOL_ID = "ellipse";
export const LINE_TOOL_ID = "line";

// ---------------------------------------------------------------------------
// Events (§3.5 — USER space; the app converts, tools never see a DOM event)
// ---------------------------------------------------------------------------

export interface ToolPointerEvent {
  /** User-space x — already through the injected CTM (§3.7/§8.15). */
  x: number;
  /** User-space y. */
  y: number;
  /** Pointer button: 0 = primary. Tools ignore non-primary buttons (recorded S3 judgment). */
  button: number;
  shift: boolean;
  alt: boolean;
}

// ---------------------------------------------------------------------------
// Transient gesture chrome (§2.1.2/§2.1.3/§3.5)
// ---------------------------------------------------------------------------

/**
 * The transient overlay input a tool publishes DURING a gesture — snap
 * guides (§2.1.2), the marquee rubber-band (§2.1.3), the in-flight draft
 * shape (§3.5: "the draft in-flight state lives in the tool"). This is
 * gesture chrome, NOT model state: it never enters `EditorState`, and the
 * host (S6's SvgCanvas) forwards it to the renderer's `syncOverlay` — the
 * §3.7 overlay parameter grows these exact fields (recorded handoff note).
 */
export interface ToolGestureOverlay {
  /** Alignment guides for the current move gesture (empty = none). */
  snapGuides?: readonly Guide[];
  /** The normalized rubber-band rect while a marquee is dragging. */
  marquee?: WorldBox;
  /** The shape being drafted by a creation tool (rect/ellipse/line). */
  draftShape?: Shape;
}

// ---------------------------------------------------------------------------
// The context tools are handed (§3.5)
// ---------------------------------------------------------------------------

/**
 * Everything a tool may touch. Additive deltas from the §3.5 sketch, each
 * recorded (the sketch predates the P2 coalescing + chrome designs):
 *   - `dispatch` takes the bus's `{ transient?: true }` opts (§2.1.3:
 *     "the tool dispatches with { transient: true }");
 *   - `endGesture` / `undo` close and (for Escape-cancel) revert the
 *     transient window (§3.6/§2.1.3);
 *   - `setGestureOverlay` publishes transient chrome (§2.1.2);
 *   - `nextShapeId` is the instance's session-local id factory (model.ts,
 *     §4.2) — the creation tools reserve ids at pointerdown.
 */
export interface ToolContext {
  /** The current snapshot AT EVENT TIME (§3.5: via store.getSnapshot()). */
  getState(): EditorState;
  /** Model mutations — commands ONLY, tools never call store.set (§3.5). */
  dispatch(cmd: EditorCommand, opts?: { transient?: boolean }): void;
  /** Finalizes the open transient gesture window (pointerup). No-op when none is open. */
  endGesture(): void;
  /** Undo the top stack entry — Escape-cancel reverts a dispatched gesture with it. */
  undo(): void;
  /** Replace the selection (the store filters dead ids). NOT undoable. */
  select(ids: readonly string[]): void;
  /** Switch the active tool. NOT undoable. */
  setTool(id: string): void;
  /** Publish/clear transient gesture chrome; `null` clears (see ToolGestureOverlay). */
  setGestureOverlay(overlay: ToolGestureOverlay | null): void;
  /** The editor instance's session-local shape id factory ("s1", "s2", …). */
  nextShapeId(): string;
  /** The pure geometry helpers (§3.3) — the same module tools may import directly. */
  geometry: typeof geometryApi;
}

// ---------------------------------------------------------------------------
// The tool interface (§3.5)
// ---------------------------------------------------------------------------

export interface Tool {
  readonly id: string;
  /**
   * Display name for the toolbar — hard-coded English (§5.3, i18n removed
   * by operator decision). Additive to the §3.5 sketch (recorded): the
   * toolbar renders from `registry.list()` (§5.2) and needs a label.
   */
  readonly name: string;
  /** CSS cursor hint for the canvas (§3.5). */
  readonly cursor: string;
  onPointerDown?(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerMove?(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerUp?(e: ToolPointerEvent, ctx: ToolContext): void;
  /**
   * Optional per-tool key handling; return true when handled. The app
   * routes keyboard events: shortcuts → tool onKeyDown → global bindings
   * (§3.7), so a tool only claims keys it owns gesture-state for.
   */
  onKeyDown?(key: string, ctx: ToolContext): boolean;
}
