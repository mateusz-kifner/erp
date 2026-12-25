// CanvasContextMenu.tsx — the canvas context menu for selected components
// (TODO 6.14d — "reproducing most Inkscape context-menu settings"). The
// ITEM model + applicability live in ./canvas-context-menu (pure); this
// component renders the app's Radix ContextMenu kit and wires each entry
// to the command bus. SvgCanvas owns the right-click GATE (hit-test →
// Inkscape-style selection → open/suppress); this component never sees a
// pointer event.
//
// Recorded 6.14d judgments (operator asleep — best judgment, undoable;
// the full list is in the commit body + report):
//   - The menu wraps the <svg> via ContextMenuTrigger asChild: Radix's
//     Slot composes the child's onContextMenu (SvgCanvas's gate) FIRST,
//     then the trigger's open handler — and the trigger's composeEvent-
//     Handlers skips opening when the gate called preventDefault (the
//     "nothing to act on" suppression; verified against @radix-ui/
//     primitive's composeEventHandlers).
//   - Every action dispatches through the command bus, NON-transient —
//     ONE undo entry per menu click (§2.1.3), with the PropertiesPanel
//     endGesture belt (a stale transient window can never swallow a
//     discrete commit).
//   - Duplicate/Paste clone through `add-shapes` (the 6.14d atomic batch
//     append) with collision-free fresh ids (withFreshIds — the S11
//     discipline in pure form), then SELECT the new shapes (Inkscape
//     selects what it created). Duplicate places the copies on top
//     (Inkscape: "on top of the original"); PASTE lands in place (the
//     clipboard's own coordinates — recorded; Inkscape's plain Paste is
//     in-place too, and this editor has no pointer-anchored paste
//     pipeline).
//   - Flip/rotate pivot on the selection's UNION box center
//     (selectionWorldBox — a single shape's union box is its own box, so
//     ONE code path covers single + multi; the world matrix composes ON
//     TOP of each shape's transform — mul(world, transform), the SVG
//     transform-list convention). rotationAround(±90) carries cos/sin
//     epsilon (~6e-17) — invisible everywhere: the renderer and the
//     serializer both round to 3 decimals (§4.1), the panel rounds the
//     degree readout.
//   - Reset rotation dispatches the 6.14b `reset-rotation` command for
//     the WHOLE selection (the command takes ids; the panel's single-
//     selection gate was a panel-UI decision, recorded there — the menu
//     applies the common subset).
//   - The clipboard is component state (a useState of shape snapshots):
//     session-local like Inkscape's, NOT persisted, NOT undoable (it is
//     view-level traffic; the paste itself is one undo entry). Cut =
//     copy + delete; the clipboard survives document resets (Inkscape
//     parity — recorded).
//   - The "Del" shortcut hint rides the ONE bound key (shortcuts.ts
//     Delete/Backspace). Inkscape's Ctrl+X/C/V/D chords are NOT shown:
//     this editor consumes Ctrl only for undo/redo (recorded S11), and a
//     hint for a dead key is a lie. Adding the chords to shortcuts.ts is
//     out of this stage's scope (S11's set is adjudicated "minimal").
//   - Children are typed via the GLOBAL React namespace (the PanelGroup
//     precedent): the root tsc resolves an imported ReactNode prop to a
//     different @types/react copy and trips the pre-existing TS2322
//     debt — this file must not add to it.
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants (§5.3 convention).
import { useMemo, useState } from "react"
import {
  mul,
  rotationAround,
  scaleAround,
  selectionWorldBox,
} from "@bluevoid/svg-editor"
import type {
  EditorCommand,
  EditorState,
  EditorStoreFacade,
  Matrix6,
  ReorderAction,
  Shape,
  ShapeKind,
} from "@bluevoid/svg-editor"

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/ContextMenu"

import { canvasMenuEntriesFor, withFreshIds } from "./canvas-context-menu"
import type { CanvasMenuItemId } from "./canvas-context-menu"
import { useSvgEditorStore } from "./useSvgEditorStore"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

/** The z-order labels are the app's adjudicated LayersPanel vocabulary
 *  (recorded: Inkscape's context menu has no z-order items at all — they
 *  live in its Arrange menu). */
const ITEM_LABELS: Record<CanvasMenuItemId, string> = {
  cut: "Cut",
  copy: "Copy",
  paste: "Paste",
  duplicate: "Duplicate",
  delete: "Delete",
  "to-front": "Bring to front",
  forward: "Bring forward",
  backward: "Send backward",
  "to-back": "Send to back",
  "flip-horizontal": "Flip horizontal",
  "flip-vertical": "Flip vertical",
  "rotate-cw": "Rotate 90° clockwise",
  "rotate-ccw": "Rotate 90° counter-clockwise",
  "reset-rotation": "Reset rotation",
}

/** The ONE bound shortcut hint (shortcuts.ts Delete/Backspace). */
const DELETE_SHORTCUT = "Del"

// ---------------------------------------------------------------------------
// Bridge selectors (module-level PURE; snapshot references — S5 contract)
// ---------------------------------------------------------------------------

const selectSelection = (s: EditorState): readonly string[] => s.selection
const selectShapes = (s: EditorState): readonly Shape[] => s.document.shapes

export interface CanvasContextMenuProps {
  /** The editor instance — created by the PAGE OWNER (§3.4 rule 1). */
  facade: EditorStoreFacade
  /** The trigger element — SvgCanvas's <svg>. One element (asChild). */
  children: React.ReactElement
}

export function CanvasContextMenu({
  facade,
  children,
}: CanvasContextMenuProps) {
  const selection = useSvgEditorStore(facade.store, selectSelection)
  const shapes = useSvgEditorStore(facade.store, selectShapes)
  const [clipboard, setClipboard] = useState<readonly Shape[] | null>(null)

  // The selected kinds for the applicability function (selection order).
  // The store prunes dead ids, but the byId map keeps the read honest
  // (PropertiesPanel precedent) — a stale id contributes no kind.
  const kinds = useMemo(() => {
    const byId = new Map(shapes.map((s) => [s.id, s]))
    return selection
      .map((id) => byId.get(id)?.kind)
      .filter((kind): kind is ShapeKind => kind !== undefined)
  }, [shapes, selection])

  const entries = canvasMenuEntriesFor({
    kinds,
    hasClipboard: clipboard !== null,
  })

  // -- event-time reads (§3.5 discipline — never a stale render closure) ----

  /** The selected shapes in DOCUMENT order (z-order semantics: duplicate
   *  and paste append in this order). */
  const selectedShapesNow = (): Shape[] => {
    const snap = facade.store.getSnapshot()
    const selected = new Set(snap.selection)
    return snap.document.shapes.filter((s) => selected.has(s.id))
  }

  /** Discrete menu action — endGesture belt FIRST (PropertiesPanel
   *  precedent), then ONE undo entry. */
  const commit = (cmd: EditorCommand): void => {
    facade.commands.endGesture()
    facade.commands.dispatch(cmd)
  }

  // -- the clipboard section --------------------------------------------------

  const handleCopy = (): void => {
    setClipboard(selectedShapesNow())
  }

  const handleCut = (): void => {
    const snap = facade.store.getSnapshot()
    const selected = new Set(snap.selection)
    setClipboard(snap.document.shapes.filter((s) => selected.has(s.id)))
    commit({ type: "delete-shapes", ids: snap.selection })
  }

  /** Paste/copy clones with fresh collision-free ids, append on top
   *  (add-shapes — ONE undo entry), then select the new shapes. */
  const cloneInto = (sources: readonly Shape[]): void => {
    if (sources.length === 0) return
    const snap = facade.store.getSnapshot()
    const clones = withFreshIds(
      sources,
      new Set(snap.document.shapes.map((s) => s.id))
    )
    commit({ type: "add-shapes", shapes: clones })
    facade.commands.select(clones.map((c) => c.id))
  }

  const handlePaste = (): void => {
    cloneInto(clipboard ?? [])
  }

  const handleDuplicate = (): void => {
    cloneInto(selectedShapesNow())
  }

  // -- the object section -----------------------------------------------------

  const handleDelete = (): void => {
    commit({
      type: "delete-shapes",
      ids: facade.store.getSnapshot().selection,
    })
  }

  const handleReorder = (action: ReorderAction): void => {
    commit({
      type: "reorder-shapes",
      action,
      ids: facade.store.getSnapshot().selection,
    })
  }

  // -- the transform section --------------------------------------------------

  /** Flip/rotate the selection about the center of its UNION box (single:
   *  the shape's own box; multi: the common-subset box — one code path).
   *  The world-space matrix composes ON TOP of each target's own
   *  transform (mul(world, transform) applies the shape's first — the
   *  SVG transform-list convention, geometry.ts). */
  const handleTransform = (
    makeWorldMatrix: (cx: number, cy: number) => Matrix6
  ): void => {
    const snap = facade.store.getSnapshot()
    const selected = new Set(snap.selection)
    const targets = snap.document.shapes.filter((s) => selected.has(s.id))
    const box = selectionWorldBox(targets)
    if (box === null) return
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    const world = makeWorldMatrix(cx, cy)
    commit({
      type: "transform-shapes",
      changes: targets.map((s) => ({
        id: s.id,
        matrix: mul(world, s.transform),
      })),
    })
  }

  const handlers: Record<CanvasMenuItemId, () => void> = {
    cut: handleCut,
    copy: handleCopy,
    paste: handlePaste,
    duplicate: handleDuplicate,
    delete: handleDelete,
    "to-front": () => handleReorder("to-front"),
    forward: () => handleReorder("forward"),
    backward: () => handleReorder("backward"),
    "to-back": () => handleReorder("to-back"),
    "flip-horizontal": () =>
      handleTransform((cx, cy) => scaleAround(cx, cy, -1, 1)),
    "flip-vertical": () =>
      handleTransform((cx, cy) => scaleAround(cx, cy, 1, -1)),
    "rotate-cw": () => handleTransform((cx, cy) => rotationAround(cx, cy, 90)),
    "rotate-ccw": () =>
      handleTransform((cx, cy) => rotationAround(cx, cy, -90)),
    "reset-rotation": () =>
      commit({
        type: "reset-rotation",
        ids: facade.store.getSnapshot().selection,
      }),
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        {entries.map((entry, index) =>
          entry === "separator" ? (
            <ContextMenuSeparator key={`separator-${index}`} />
          ) : (
            <ContextMenuItem key={entry} onSelect={handlers[entry]}>
              {ITEM_LABELS[entry]}
              {entry === "delete" && (
                <ContextMenuShortcut>{DELETE_SHORTCUT}</ContextMenuShortcut>
              )}
            </ContextMenuItem>
          )
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}
