// shortcuts.ts — the editor's global keyboard bindings (step 6.8, stage
// S11; design: docs/svg-editor-plan.md §2 #13 + §2.1.1 zoom keys + §5.4's
// "canvas-focus scoping"). PURE handler: reads/writes only through the
// facade, never touches the event beyond reading it — the CALLER
// (SvgCanvas's onKeyDown seam) owns preventDefault.
//
// The minimal set (§2 #13 — "nothing beyond this set in v1"):
//   V/R/C/L tool switches · Delete/Backspace delete selection ·
//   Escape deselect fallback · arrows nudge 1 px (Shift 10 px) ·
//   Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z + Ctrl+Y redo ·
//   +/= zoom in, - zoom out, 0 reset (§2.1.1).
//
// Recorded S11 judgments (operator asleep — best judgment, undoable; all
// also in the commit body):
//   - CHAIN ORDER: the active tool's onKeyDown runs FIRST, these bindings
//     SECOND (SvgCanvas wires it). §3.7's literal "shortcuts → tool
//     onKeyDown → global bindings" would steal Escape: the select tool
//     owns gesture-cancel/deselect, and a global Escape running first
//     would consume the event before the tool ever sees it. Plan-wording
//     correction — flagged in the S11 report.
//   - Escape here is only the FALLBACK deselect (non-select tools with a
//     live selection): the select tool consumes Escape before this runs.
//   - MODIFIER HYGIENE: Ctrl/Cmd combos are consumed ONLY for the undo/
//     redo chords — Ctrl+R (reload), Ctrl+L (address bar) etc. pass
//     through unconsumed and unhandled; Alt is never consumed (AltGr
//     composes characters on some layouts). metaKey counts as ctrlKey
//     (Cmd+Z is the macOS undo).
//   - Tool keys are case-insensitive ("r" and "R" both switch) and gated
//     on the registry — a custom registry without a tool never gets a
//     surprise switch (§3.5's registry is the single tool source).
//   - NUDGE composes mul(translate(dx·step, dy·step), shape.transform) —
//     mul(a, b) applies b FIRST (SVG transform-list convention; the
//     select-tool move precedent) — so the nudge lands in WORLD space on
//     top of whatever transform the shape already carries.
//   - One UNDO ENTRY PER KEYPress: the nudge dispatch is NON-transient
//     (transient coalescing is for pointer gestures, §2.1.3); holding an
//     arrow key therefore stacks entries — recorded, acceptable for v1.
//   - The TYPING GUARD (§4.6 pattern) lives in the pure handler, not the
//     seam: inputs/textareas/selects/contenteditable never trigger a
//     binding (S8's numeric fields included) — and it's unit-testable.
//   - zoomByStep/resetZoomView live HERE so the keyboard and the canvas
//     corner cluster share ONE implementation (the S6 cluster delegates;
//     behavior identical, dedup recorded).
//   - i18n: REMOVED by operator decision — no user-facing strings live
//     here at all (§5.3/§10 entry 17 carry over unchanged).
import {
  ELLIPSE_TOOL_ID,
  LINE_TOOL_ID,
  mul,
  RECT_TOOL_ID,
  SELECT_TOOL_ID,
  translate,
  zoomAtPoint,
} from "@bluevoid/svg-editor"
import type {
  EditorStoreFacade,
  Point,
  ToolRegistry,
} from "@bluevoid/svg-editor"

// ---------------------------------------------------------------------------
// Tuning constants (feel — not user-facing)
// ---------------------------------------------------------------------------

/** Corner-button AND keyboard zoom steps, viewport-center anchored (§2.1.1). */
export const ZOOM_STEP_IN_FACTOR = 1.25
export const ZOOM_STEP_OUT_FACTOR = 0.8

/** Arrow nudge steps (§2 #13: 1 px, Shift 10 px). */
const NUDGE_STEP = 1
const NUDGE_STEP_FAST = 10

// ---------------------------------------------------------------------------
// Key maps
// ---------------------------------------------------------------------------

/** §2 #13 tool keys — case-insensitive (lowercased at lookup). */
const TOOL_KEY_TO_ID: Readonly<Record<string, string>> = {
  v: SELECT_TOOL_ID,
  r: RECT_TOOL_ID,
  c: ELLIPSE_TOOL_ID,
  l: LINE_TOOL_ID,
}

/** §2 #13 arrows — world-space nudge directions (y grows downward). */
const ARROW_DIRECTION: Readonly<Record<string, readonly [number, number]>> = {
  ArrowRight: [1, 0],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowUp: [0, -1],
}

// ---------------------------------------------------------------------------
// Typing-context guard (§4.6 pattern — the email-plan precedent)
// ---------------------------------------------------------------------------

/**
 * True when the event target is a text-entry surface where every binding
 * must stand down: input/textarea/select + contenteditable. SvgCanvas's
 * space-pan tracker shares THIS guard (single copy — the S6 local one is
 * gone). The structural cast mirrors the S6 implementation: jsdom and the
 * browser both expose tagName off any element-like.
 *
 * contenteditable is checked TWO ways (recorded S11 judgment): the
 * browser's `isContentEditable` ground truth AND the attribute
 * ("true"/""/plaintext-only) — jsdom's `isContentEditable` is a verified
 * gap (always false), and the attribute path is exact in real browsers
 * too (only "false" opts out).
 */
export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (el === null || typeof el.tagName !== "string") return false
  if (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT"
  ) {
    return true
  }
  const contentEditable = el.getAttribute("contenteditable")
  return (
    el.isContentEditable === true ||
    (contentEditable !== null && contentEditable !== "false")
  )
}

// ---------------------------------------------------------------------------
// Zoom (shared by the keyboard bindings and the canvas corner cluster)
// ---------------------------------------------------------------------------

/**
 * The measured viewport pane size in screen px (TODO 6.14a). Optional on
 * every zoom entry point below: with no measurement the functions keep the
 * pre-6.14a canvas-anchored behavior (and the headless/jsdom tests pin it),
 * with one they anchor at the VIEWPORT center and reset re-centers the page.
 */
export interface ViewportSize {
  width: number
  height: number
}

function isUsableViewport(viewport: ViewportSize | undefined): viewport is ViewportSize {
  return (
    viewport !== undefined &&
    Number.isFinite(viewport.width) &&
    viewport.width > 0 &&
    Number.isFinite(viewport.height) &&
    viewport.height > 0
  )
}

/**
 * The pan values that CENTER the canvas in a viewport of `viewport` px at
 * `zoom` (TODO 6.14a — the 6.14a default view): viewBox origin such that
 * the canvas rect sits in the middle of the visible region.
 */
export function centeredPan(
  canvas: { width: number; height: number },
  zoom: number,
  viewport: ViewportSize
): Point {
  return [
    canvas.width / 2 - viewport.width / (2 * zoom),
    canvas.height / 2 - viewport.height / (2 * zoom),
  ]
}

/**
 * Step the zoom by `factor`. Anchored at the VIEWPORT CENTER when a measured
 * viewport is given (6.14a: the pane IS the viewport now, so the canvas
 * center is no longer the screen center); at the CANVAS center otherwise —
 * the exact S6 corner-button behavior, extracted verbatim so the `+`/`-`
 * keys and the buttons cannot drift apart (§2.1.1: "both about the canvas
 * center").
 */
export function zoomByStep(
  facade: EditorStoreFacade,
  factor: number,
  viewport?: ViewportSize
): void {
  const snap = facade.store.getSnapshot()
  const { view, document: doc } = snap
  const center: Point = isUsableViewport(viewport)
    ? [view.panX + viewport.width / (2 * view.zoom), view.panY + viewport.height / (2 * view.zoom)]
    : [
        view.panX + doc.canvas.width / (2 * view.zoom),
        view.panY + doc.canvas.height / (2 * view.zoom),
      ]
  const next = zoomAtPoint(view, factor, center)
  facade.commands.setView({
    zoom: next.zoom,
    panX: next.panX,
    panY: next.panY,
  })
}

/**
 * Reset the view (zoom 1, page centered) — §2.1.1's `0` key and the corner
 * readout. With a measured viewport the reset re-centers the page in it
 * (pan 0,0 under the 6.14a geometry would park the page in the top-left
 * corner); without one it keeps the pre-6.14a `{ zoom: 1, panX: 0, panY: 0 }`.
 */
export function resetZoomView(
  facade: EditorStoreFacade,
  viewport?: ViewportSize
): void {
  if (!isUsableViewport(viewport)) {
    facade.commands.setView({ zoom: 1, panX: 0, panY: 0 })
    return
  }
  const { canvas } = facade.store.getSnapshot().document
  const [panX, panY] = centeredPan(canvas, 1, viewport)
  facade.commands.setView({ zoom: 1, panX, panY })
}

// ---------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------

/**
 * The event fields the handler reads — STRUCTURAL so the pure handler stays
 * testable without a React (or even DOM-event) instance. React's
 * KeyboardEvent is assignable to this; the seam passes it straight through.
 */
export interface ShortcutKeyEvent {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  readonly target: EventTarget | null
}

/**
 * Handle one keypress against the editor state. Returns TRUE when the key
 * was CONSUMED (the caller then preventDefaults) — false means "not mine":
 * typing contexts, unhandled keys, and browser chords all pass through.
 *
 * Order of checks: typing guard → undo/redo chords (the only Ctrl/Cmd
 * consumers) → tool keys → delete/escape/nudge → zoom keys. The snapshot
 * is read ONCE at the top (event-time read, §3.5 discipline — one
 * consistent view per keypress).
 */
export function handleEditorShortcut(
  facade: EditorStoreFacade,
  registry: ToolRegistry,
  e: ShortcutKeyEvent,
  viewport?: ViewportSize
): boolean {
  // §4.6: never fire a binding from a text-entry surface (S8's numeric
  // fields, the properties panel inputs, future search boxes).
  if (isTypingTarget(e.target)) return false

  const snap = facade.store.getSnapshot()

  // Undo/redo — the ONLY Ctrl/Cmd consumers (recorded: every other combo
  // is a browser/app chord and must not be consumed or acted upon).
  if (e.ctrlKey || e.metaKey) {
    const k = e.key.toLowerCase()
    if (k === "z") {
      if (e.shiftKey) facade.commands.redo()
      else facade.commands.undo()
      return true
    }
    if (k === "y") {
      facade.commands.redo()
      return true
    }
    return false
  }
  if (e.altKey) return false

  // Tool switches — case-insensitive, registry-gated (§3.5).
  const toolId = TOOL_KEY_TO_ID[e.key.toLowerCase()]
  if (toolId !== undefined) {
    if (registry.get(toolId) === undefined) return false
    facade.commands.setTool(toolId)
    return true
  }

  // Arrow nudge — world-space, composes over the shape's own transform.
  const dir = ARROW_DIRECTION[e.key]
  if (dir !== undefined) {
    if (snap.selection.length === 0) return false
    const step = e.shiftKey ? NUDGE_STEP_FAST : NUDGE_STEP
    const selected = new Set(snap.selection)
    const changes = snap.document.shapes
      .filter((shape) => selected.has(shape.id))
      .map((shape) => ({
        id: shape.id,
        matrix: mul(translate(dir[0] * step, dir[1] * step), shape.transform),
      }))
    // NON-transient: one undo entry per keypress (recorded above).
    facade.commands.dispatch({ type: "transform-shapes", changes })
    return true
  }

  switch (e.key) {
    case "Delete":
    case "Backspace": {
      if (snap.selection.length === 0) return false
      facade.commands.dispatch({ type: "delete-shapes", ids: snap.selection })
      return true
    }
    case "Escape": {
      // FALLBACK deselect only — the select tool consumes Escape first
      // (gesture-cancel/deselect is tool-owned, recorded above). This
      // covers non-select tools with a live selection (e.g. switch to
      // rect with a selection carried over, then Escape).
      if (snap.selection.length === 0) return false
      facade.commands.select([])
      return true
    }
    case "+":
    case "=": {
      zoomByStep(facade, ZOOM_STEP_IN_FACTOR, viewport)
      return true
    }
    case "-": {
      zoomByStep(facade, ZOOM_STEP_OUT_FACTOR, viewport)
      return true
    }
    case "0": {
      resetZoomView(facade, viewport)
      return true
    }
    default:
      return false
  }
}
