// SvgCanvas.tsx — the editor canvas: pointer plumbing, zoom-correct CTM
// injection, wheel zoom + space-drag pan, and the corner zoom cluster
// (step 6.8, stage S6; design: docs/svg-editor-plan.md §3.7).
//
// Role split (§3.7): React owns the <svg> ELEMENT and its attributes
// (width/height/viewBox — rendered here through the bridge); the renderer
// (./renderer) owns CHILDREN only. This file never imports
// @svgdotjs/svg.js — renderer.ts is the single consumer — and never calls
// a layout-bound API other than getScreenCTM (the ONE sanctioned screen→
// user seam, §8.15).
//
// Coordinate contract (§3.5/§3.7/§8.15): tools receive USER-space pointers.
// The conversion is `getScreenCTM().inverse()` applied per event — the CTM
// inverse is computed ONCE per gesture and cached (the plan's "one
// getScreenCTM().inverse() per gesture"); wheel zooms take a FRESH CTM per
// event (the zoom itself changes the mapping). NAMED SEAM (recorded): a
// wheel zoom MID-gesture leaves the cached gesture inverse stale until the
// gesture ends — v1 accepts this (wheel-during-drag is not a shipped
// interaction); the fix, if ever needed, is recomputing per event.
//
// Recorded S6 judgments (operator asleep — best judgment, undoable; all in
// the commit bodies):
//   - Props are { facade, registry }: the PAGE OWNER creates the editor
//     instance (useState(() => createEditorStore()), §3.4 rule 1) because
//     S7's toolbar needs the registry at page level; SvgCanvas owns the
//     renderer bound to its <svg> + the ToolContext. (Recorded reading of
//     §3.7's "creates store+renderer per editor instance".)
//   - Wheel factor exp(-deltaY · 0.001) ≈ 1.105× per 100px notch, anchored
//     at the cursor (zoomAtPoint — the doc point under the cursor stays
//     put). deltaMode normalization (line/page vs pixel deltas) is a NAMED
//     LIMITATION: v1 assumes pixels, which every major browser reports for
//     trackpads/wheels in practice.
//   - Button zoom anchors at the VIEWPORT CENTER (factor 1.25 in / 0.8
//     out); the readout button resets { zoom: 1, panX: 0, panY: 0 }.
//   - Pan is space-drag (grab): pan' = startPan − (userNow − userStart),
//     both user points through the CACHED gesture inverse. Space is tracked
//     on window keydown/keyup (e.code === "Space") with an isTypingTarget
//     guard and NO preventDefault (space must still activate a focused
//     button); window blur clears the held state. Pan intercepts BEFORE the
//     tool at pointerdown — no shape is drafted while space is held.
//   - Primary button only; setPointerCapture for the gesture's duration;
//     NO preventDefault on pointerdown (click-to-focus keeps the keyboard
//     seam working); pointercancel routes through the pointerup path; v1 is
//     SINGLE-pointer (the core bus already records the assumption).
//   - Keyboard seam (§3.7): svg tabIndex=0 + onKeyDown routes to the active
//     tool's onKeyDown FIRST; S11's global bindings (./shortcuts) attach
//     AFTER this seam — the chain order is a recorded §3.7 WORDING CORRECTION
//     (shortcuts-first would steal the select tool's Escape gesture-cancel).
//   - Tool lifecycle stays in the tools: select-tool opens/closes the
//     transient window (endGesture) itself; draw-tools commit NON-transient
//     on pointerup. The canvas only forwards events (§3.5).
//   - Zoom cluster: app-local Radix Tooltip kit with a LOCAL
//     TooltipProvider — the /erp layout mounts one, but a bare harness (or
//     any future non-layout host) would not; nesting providers is legal.
//     SimpleTooltip was rejected: its .tooltip CSS classes are absent from
//     this app's styles.css (verified).
//   - The svg styling (white bg, zinc ring, select-none/touch-none) and the
//     absolute bottom-right cluster position are PROVISIONAL — S7 owns the
//     canvas-area layout and chrome.
//   - S11: the tool context's shape-id dispenser is collision-safe
//     (createCollisionSafeIdFactory below) — imported files and restored
//     drafts carry their own s1..sN ids (§4.2), which a bare counter would
//     re-hand-out (the add-shape reducer rejects duplicates SILENTLY). The
//     open→edit flow is the S11 proof, so the fix lands with it.
//   - S11: the global bindings live in ./shortcuts (pure handler; this file
//     only wires the chain + preventDefault), the typing guard is shared
//     (the S6 local copy is gone), and the corner cluster delegates to
//     shortcuts' zoomByStep/resetZoomView — ONE zoom implementation for
//     the buttons and the `+`/`-`/`0` keys (behavior identical, dedup).
//   - 6.14a (viewport revision): the <svg> ELEMENT is now the VIEWPORT — it
//     fills the pane (h-full w-full, no width/height attributes) and the
//     document canvas renders INSIDE it as the renderer's page rect. The
//     viewBox is the MEASURED pane size over zoom (`panX panY w/z h/z`), so
//     1 user unit stays exactly `zoom` screen px and every downstream math
//     (CTM inverse, 1/zoom chrome, zoomAtPoint anchoring) is untouched. The
//     pane size comes from a ResizeObserver on the root div; headless
//     (jsdom, no RO callback) reports 0×0 and the viewBox falls back to the
//     canvas size — the pre-6.14a geometry, which keeps the S6 test battery
//     honest. On the FIRST measured size the view centers the page
//     (centeredPan); PC28: centering is keyed on the DOCUMENT reference — a
//     reset (open/New/restore) parks the view at the origin default, so it
//     re-centers per document, while a mutated document (canvas resize)
//     keeps the user's view (viewport resizes never re-center — convention).
//     The white-bg + ring chrome moved onto the page rect (renderer).
//
//   - 6.14d (context menu): the <svg> is wrapped by CanvasContextMenu
//     (ContextMenuTrigger asChild — Radix Slot composes THIS file's
//     onContextMenu gate first, then the trigger's open) and the gate
//     (./handleContextMenu) applies Inkscape's right-click selection rule
//     through the same pure hit-test the tools use (topmostAt + the CTM
//     inverse): an unselected hit replaces the selection, a selected hit
//     or a miss keeps it, and with nothing to act on the menu is
//     suppressed via preventDefault (which also skips Radix's open —
//     composeEventHandlers' default-prevented check).
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top of the file (§5.3 convention).
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from "react"
import { IconZoomIn, IconZoomOut } from "@tabler/icons-react"
import {
  applyToPoint,
  createShapeIdFactory,
  createToolContext,
  invert,
  topmostAt,
  zoomAtPoint,
} from "@bluevoid/svg-editor"
import type {
  EditorDocument,
  EditorState,
  EditorStoreFacade,
  Matrix6,
  Point,
  ToolGestureOverlay,
  ToolPointerEvent,
  ToolRegistry,
} from "@bluevoid/svg-editor"

import Button from "@/components/ui/Button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/Tooltip"

import { CanvasContextMenu } from "./CanvasContextMenu"
import { createRenderer, round3 } from "./renderer"
import type { SvgEditorRenderer } from "./renderer"
import {
  handleEditorShortcut,
  centeredPan,
  isTypingTarget,
  resetZoomView,
  zoomByStep,
  ZOOM_STEP_IN_FACTOR,
  ZOOM_STEP_OUT_FACTOR,
} from "./shortcuts"
import { useSvgEditorStore } from "./useSvgEditorStore"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

const CANVAS_ARIA_LABEL = "SVG editor canvas"
const ZOOM_IN_LABEL = "Zoom in"
const ZOOM_OUT_LABEL = "Zoom out"
const RESET_ZOOM_LABEL = "Reset zoom"

// ---------------------------------------------------------------------------
// Tuning constants (paint/feel — not user-facing)
// ---------------------------------------------------------------------------

/** Wheel zoom sensitivity: exp(-deltaY · 0.001) ≈ 1.105× per 100px notch. */
const WHEEL_ZOOM_DELTA = 0.001

/**
 * The bridge's state selector — module-level PURE identity (the S5 selector
 * contract: stable module reference, returns a reference INSIDE the
 * snapshot). SvgCanvas renders the whole state because every slice feeds
 * the canvas: document (shapes + canvas size), view (viewBox/grid), the
 * active tool (cursor + gesture routing).
 */
const selectState = (s: EditorState): EditorState => s

/**
 * Collision-safe shape-id dispenser (S11 — recorded in the header and the
 * commit body): imported files (§4.2) and restored drafts bring their own
 * s1..sN ids, while the bare createShapeIdFactory counter would re-hand-out
 * "s1" on top of an existing "s1" — and the add-shape reducer rejects
 * duplicate ids SILENTLY (a drawn shape would vanish). The dispenser skips
 * ids taken by the LIVE document at hand-out time (event-time snapshot
 * read — the §3.5 discipline), so drawing after open/restore is always
 * collision-free.
 */
function createCollisionSafeIdFactory(facade: EditorStoreFacade): () => string {
  const next = createShapeIdFactory()
  return () => {
    let id = next()
    while (
      facade.store
        .getSnapshot()
        .document.shapes.some((shape) => shape.id === id)
    ) {
      id = next()
    }
    return id
  }
}

/**
 * One in-flight pointer gesture. The CTM inverse is cached at pointerdown —
 * ONE getScreenCTM().inverse() per gesture (the plan's §3.7 discipline);
 * pan additionally caches the gesture-start user point + view pan.
 */
type CanvasGesture =
  | { kind: "tool"; pointerId: number; inv: Matrix6 }
  | {
      kind: "pan"
      pointerId: number
      inv: Matrix6
      startUser: Point
      startPan: Point
    }

/**
 * The element's content-box size in px, via ResizeObserver (TODO 6.14a).
 * 0×0 until the first observation — headless environments (jsdom's RO stub
 * never fires) keep the 0×0 fallback forever, which is exactly the
 * pre-6.14a canvas geometry the test battery pins.
 */
function useElementSize(ref: React.RefObject<HTMLDivElement | null>): {
  width: number
  height: number
} {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const el = ref.current
    if (el === null) return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry === undefined) return
      const { width, height } = entry.contentRect
      setSize((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height }
      )
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return size
}

export interface SvgCanvasProps {
  /** The editor instance — created by the PAGE OWNER (§3.4 rule 1). */
  facade: EditorStoreFacade
  /** The tool registry — shared with S7's toolbar (registry.list()). */
  registry: ToolRegistry
}

export function SvgCanvas({ facade, registry }: SvgCanvasProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const rendererRef = useRef<SvgEditorRenderer | null>(null)
  /** The tool's latest gesture chrome, replayed on every state commit. */
  const overlayRef = useRef<ToolGestureOverlay | null>(null)
  const gestureRef = useRef<CanvasGesture | null>(null)

  const state = useSvgEditorStore(facade.store, selectState)

  const [spaceHeld, setSpaceHeld] = useState(false)
  const [panning, setPanning] = useState(false)

  // -- viewport measurement (TODO 6.14a) ---------------------------------------

  const rootRef = useRef<HTMLDivElement>(null)
  const size = useElementSize(rootRef)
  /** Event-time read of the measured size for the gesture/shortcut handlers
   *  (render closures would freeze it — the S4 stable-handler lesson). */
  const sizeRef = useRef(size)
  sizeRef.current = size

  // -- tool-context wiring ----------------------------------------------------

  /**
   * The overlay sink: the tool's setGestureOverlay lands HERE — store the
   * chrome for the next commit's replay, and repaint the overlay group
   * IMMEDIATELY with an event-time snapshot read (gesture chrome must never
   * wait for a React render pass).
   */
  const sink = useCallback(
    (overlay: ToolGestureOverlay | null) => {
      overlayRef.current = overlay
      rendererRef.current?.syncOverlay(facade.store.getSnapshot(), overlay)
    },
    [facade]
  )

  /** One ToolContext per editor instance (the id dispenser is
   *  collision-safe against imported/restored ids — see above). */
  const ctx = useMemo(
    () => createToolContext(facade, createCollisionSafeIdFactory(facade), sink),
    [facade, sink]
  )

  // -- renderer lifecycle -------------------------------------------------------

  // Mount effect FIRST (declaration order): the renderer must exist before
  // the sync effect runs. Creates + initial-syncs; destroy() on unmount is
  // idempotent and only removes renderer-owned nodes (pre-existing <defs>
  // survives — pinned in renderer.test.ts).
  useEffect(() => {
    const svgEl = svgRef.current
    if (svgEl === null) return
    const renderer = createRenderer(svgEl)
    rendererRef.current = renderer
    const snap = facade.store.getSnapshot()
    renderer.sync(snap)
    renderer.syncOverlay(snap, overlayRef.current)
    return () => {
      renderer.destroy()
      rendererRef.current = null
    }
  }, [facade])

  // The single bridge → renderer effect: EVERY committed state replays both
  // passes. sync() O(1)-short-circuits on unchanged doc+view references
  // (renderer), so selection/tool/view-only commits never touch shape DOM.
  useEffect(() => {
    rendererRef.current?.sync(state)
    rendererRef.current?.syncOverlay(state, overlayRef.current)
  }, [state])

  // -- first-measure centering (TODO 6.14a) -------------------------------------

  // PC28: centering is keyed on the DOCUMENT, not on "once per mount". A
  // document reset (open / New / draft restore) clears the view to the
  // origin default — which under the 6.14a full-bleed viewport parks the
  // page in the pane's TOP-LEFT corner (the pre-6.14a geometry, where the
  // svg element WAS the canvas). Once-per-mount left those documents
  // corner-parked; centering per document matches the fresh-mount
  // convention. A MUTATED document (canvas resize) keeps the user's view:
  // its view is only ever at the origin default right after a reset, which
  // is exactly the case that needs centering.
  const centeredDocRef = useRef<EditorDocument | null>(null)
  useEffect(() => {
    if (size.width <= 0 || size.height <= 0) return // unmeasured (headless) — no-op
    // Event-time read (§3.5 discipline): the snapshot, not the render closure.
    const snap = facade.store.getSnapshot()
    if (centeredDocRef.current === snap.document) return // centered for this document
    const isFirst = centeredDocRef.current === null
    centeredDocRef.current = snap.document
    if (!isFirst) {
      // A mutated document (canvas resize) keeps the user's view; the view
      // is only at the origin default right after a reset — center that.
      const atOriginDefault =
        snap.view.zoom === 1 && snap.view.panX === 0 && snap.view.panY === 0
      if (!atOriginDefault) return
    }
    const [panX, panY] = centeredPan(snap.document.canvas, snap.view.zoom, size)
    facade.commands.setView({ panX, panY })
  }, [size, state.document, facade])

  // -- wheel zoom (native listener: React's onWheel is passive at the root) ----

  useEffect(() => {
    const svgEl = svgRef.current
    if (svgEl === null) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      // A FRESH CTM per wheel event — the zoom changes the mapping (§8.15).
      const ctm = svgEl.getScreenCTM()
      if (ctm === null) return
      const inv = invert([ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f])
      if (inv === null) return
      const [ux, uy] = applyToPoint(inv, e.clientX, e.clientY)
      const factor = Math.exp(-e.deltaY * WHEEL_ZOOM_DELTA)
      const next = zoomAtPoint(facade.store.getSnapshot().view, factor, [
        ux,
        uy,
      ])
      facade.commands.setView({
        zoom: next.zoom,
        panX: next.panX,
        panY: next.panY,
      })
    }
    svgEl.addEventListener("wheel", onWheel, { passive: false })
    return () => svgEl.removeEventListener("wheel", onWheel)
  }, [facade])

  // -- space tracking (window-level; pan intercepts before the tool) ----------

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code !== "Space") return
      if (isTypingTarget(e.target)) return // shared guard (./shortcuts)
      // NO preventDefault: space on a focused button must still activate it.
      setSpaceHeld(true)
    }
    const onKeyUp = (e: KeyboardEvent): void => {
      if (e.code === "Space") setSpaceHeld(false)
    }
    // Alt-tab / window switch mid-pan: never leave the canvas stuck in pan.
    const onBlur = (): void => setSpaceHeld(false)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [])

  // -- pointer plumbing ---------------------------------------------------------

  /** Screen → user via the cached gesture CTM inverse (§3.5/§8.15). */
  const toToolEvent = (
    inv: Matrix6,
    e: ReactPointerEvent<SVGSVGElement>
  ): ToolPointerEvent => {
    const [x, y] = applyToPoint(inv, e.clientX, e.clientY)
    return { x, y, button: e.button, shift: e.shiftKey, alt: e.altKey }
  }

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>): void => {
    if (e.button !== 0) return // primary only (recorded)
    const svgEl = svgRef.current
    if (svgEl === null) return
    const ctm = svgEl.getScreenCTM()
    if (ctm === null) return // detached / headless — no mapping, no gesture
    const inv = invert([ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f])
    if (inv === null) return
    // Event-time state read (§3.5 — never a stale render closure).
    const snap = facade.store.getSnapshot()
    svgEl.setPointerCapture(e.pointerId)
    // NO preventDefault: click-to-focus keeps the keyboard seam reachable.
    if (spaceHeld) {
      // Pan intercepts BEFORE the tool — no draft/marquee while space-held.
      const [ux, uy] = applyToPoint(inv, e.clientX, e.clientY)
      gestureRef.current = {
        kind: "pan",
        pointerId: e.pointerId,
        inv,
        startUser: [ux, uy],
        startPan: [snap.view.panX, snap.view.panY],
      }
      setPanning(true)
      return
    }
    const tool = registry.get(snap.activeToolId)
    if (tool?.onPointerDown === undefined) {
      svgEl.releasePointerCapture(e.pointerId)
      return
    }
    gestureRef.current = { kind: "tool", pointerId: e.pointerId, inv }
    tool.onPointerDown(toToolEvent(inv, e), ctx)
  }

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>): void => {
    const g = gestureRef.current
    if (g === null || g.pointerId !== e.pointerId) return
    const [ux, uy] = applyToPoint(g.inv, e.clientX, e.clientY)
    if (g.kind === "pan") {
      // Grab-drag: content follows the cursor — pan' = startPan − Δuser.
      facade.commands.setView({
        panX: g.startPan[0] - (ux - g.startUser[0]),
        panY: g.startPan[1] - (uy - g.startUser[1]),
      })
      return
    }
    const snap = facade.store.getSnapshot()
    registry.get(snap.activeToolId)?.onPointerMove?.(toToolEvent(g.inv, e), ctx)
  }

  /** pointerup AND pointercancel share this path (recorded). */
  const handlePointerEnd = (e: ReactPointerEvent<SVGSVGElement>): void => {
    const g = gestureRef.current
    if (g === null || g.pointerId !== e.pointerId) return
    gestureRef.current = null
    const svgEl = svgRef.current
    if (svgEl !== null && svgEl.hasPointerCapture(e.pointerId)) {
      svgEl.releasePointerCapture(e.pointerId)
    }
    if (g.kind === "pan") {
      setPanning(false)
      return
    }
    const snap = facade.store.getSnapshot()
    registry.get(snap.activeToolId)?.onPointerUp?.(toToolEvent(g.inv, e), ctx)
  }

  // -- right-click gate (TODO 6.14d — Inkscape behavior) ----------------------

  /**
   * The context menu's GATE (SvgCanvas owns it because only this file has
   * the svg + the sanctioned CTM seam; the menu UI lives in
   * ./CanvasContextMenu). Inkscape's selection rule, verbatim from its
   * contextmenu.cpp: right-clicking an UNSELECTED object selects it (the
   * selection REPLACES with that one shape); right-clicking an already-
   * selected object KEEPS the whole selection (so the menu acts on the
   * multi-selection); a miss keeps the selection too. Hit-testing is the
   * SAME pure geometry the tools use (topmostAt through the CTM inverse —
   * zoom-correct, §8.15).
   *
   * With NOTHING to act on (no hit, no live selection) the menu is
   * suppressed: preventDefault here skips BOTH the browser menu AND
   * Radix's trigger open (composeEventHandlers' default-prevented check —
   * verified against @radix-ui/primitive). A headless/detached svg (no
   * CTM) falls back to the selection gate alone.
   */
  const handleContextMenu = (e: ReactMouseEvent<SVGSVGElement>): void => {
    const svgEl = svgRef.current
    const snap = facade.store.getSnapshot()
    const ctm = svgEl?.getScreenCTM() ?? null
    const inv =
      ctm === null ? null : invert([ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f])
    let replacesSelection = false
    if (inv !== null) {
      const [ux, uy] = applyToPoint(inv, e.clientX, e.clientY)
      const hit = topmostAt(snap.document.shapes, ux, uy)
      if (hit !== null && !snap.selection.includes(hit.id)) {
        facade.commands.select([hit.id])
        replacesSelection = true
      }
    }
    if (!replacesSelection && snap.selection.length === 0) {
      e.preventDefault()
    }
  }

  // -- keyboard seam (§3.7 — tool FIRST, then S11's global bindings) -----------

  const handleKeyDown = (e: ReactKeyboardEvent<SVGSVGElement>): void => {
    const snap = facade.store.getSnapshot()
    const tool = registry.get(snap.activeToolId)
    // Tool onKeyDown FIRST (recorded §3.7 wording correction): the select
    // tool owns Escape (gesture-cancel / deselect) — a global binding
    // running first would consume the event before the tool sees it.
    if (tool?.onKeyDown?.(e.key, ctx) === true) {
      e.preventDefault()
      return
    }
    // Global bindings (./shortcuts — pure; THIS is the only preventDefault
    // site for the shortcut set, §2 #13). The measured viewport rides along
    // so +/−/0 anchor and reset like the corner cluster (TODO 6.14a).
    if (handleEditorShortcut(facade, registry, e, sizeRef.current)) {
      e.preventDefault()
    }
  }

  // -- zoom cluster (the handlers delegate to ./shortcuts — ONE zoom
  //    implementation for the buttons and the `+`/`-`/`0` keys) --------------

  // -- render ---------------------------------------------------------------------

  const canvas = state.document.canvas
  const { view } = state
  // viewBox = pan + the MEASURED pane over zoom (TODO 6.14a) — 1 user unit
  // stays exactly `zoom` screen px. Unmeasured (headless 0×0) falls back to
  // the canvas size: the pre-6.14a geometry the S6 tests pin.
  const vw = size.width > 0 ? size.width : canvas.width
  const vh = size.height > 0 ? size.height : canvas.height
  const viewBox = `${round3(view.panX)} ${round3(view.panY)} ${round3(
    vw / view.zoom
  )} ${round3(vh / view.zoom)}`

  const activeTool = registry.get(state.activeToolId)
  const cursor = panning
    ? "grabbing"
    : spaceHeld
      ? "grab"
      : (activeTool?.cursor ?? "default")
  const percent = Math.round(view.zoom * 100)

  return (
    <div ref={rootRef} className="relative h-full w-full">
      {/* 6.14a: the svg IS the viewport pane — it fills its container and the
          document canvas renders inside it as the renderer's page rect. The
          old white-bg + ring chrome moved onto that rect (renderer).
          TODO 6.14d: CanvasContextMenu wraps the svg (ContextMenuTrigger
          asChild) — the right-click gate below runs FIRST (Radix Slot
          composes child handlers before the trigger's open). */}
      <CanvasContextMenu facade={facade}>
        <svg
          ref={svgRef}
          viewBox={viewBox}
          tabIndex={0}
          aria-label={CANVAS_ARIA_LABEL}
          className="block h-full w-full touch-none select-none"
          style={{ cursor }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onContextMenu={handleContextMenu}
          onKeyDown={handleKeyDown}
        />
      </CanvasContextMenu>
      {/* The corner cluster sits at the pane's bottom-right (the pane is the
          viewport now — 6.14a). */}
      <div className="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-white/90 p-1 ring-1 ring-zinc-300">
        {/* LOCAL provider: a bare harness host mounts no /erp layout
            provider; nesting providers is legal (recorded). ONE provider
            wraps the WHOLE cluster — every Tooltip needs an ancestor. */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                aria-label={ZOOM_IN_LABEL}
                onClick={() => zoomByStep(facade, ZOOM_STEP_IN_FACTOR, sizeRef.current)}
              >
                <IconZoomIn className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{ZOOM_IN_LABEL}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="h-7 w-7"
                aria-label={ZOOM_OUT_LABEL}
                onClick={() => zoomByStep(facade, ZOOM_STEP_OUT_FACTOR, sizeRef.current)}
              >
                <IconZoomOut className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{ZOOM_OUT_LABEL}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="h-7 px-2 text-xs tabular-nums"
                aria-label={`${RESET_ZOOM_LABEL} — ${percent}%`}
                onClick={() => resetZoomView(facade, sizeRef.current)}
              >
                {percent}%
              </Button>
            </TooltipTrigger>
            <TooltipContent>{RESET_ZOOM_LABEL}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
    </div>
  )
}
