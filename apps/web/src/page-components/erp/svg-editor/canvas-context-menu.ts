// canvas-context-menu.ts — the context menu's item model + applicability
// (TODO 6.14d — "context menu for selected components reproducing most
// Inkscape context-menu settings"). PURE data/logic: no React, no DOM —
// the component (./CanvasContextMenu) maps entry ids onto the app's
// Radix ContextMenu kit, and SvgCanvas owns the right-click gate.
//
// The Inkscape inventory (source-checked against Inkscape's own
// src/ui/contextmenu.cpp, 1.x): the object context menu is
//   Cut · Copy · Paste (+ a "Paste Options" submenu: in place / style /
//     size / width / height variants)
//   Duplicate · Clone · Delete
//   dialog openers · Select Same submenu · Group / Ungroup (+ enter/exit)
//   Clip / Mask · Hide / Lock · unhide/unlock below cursor
// NOTE (recorded): Raise/Lower and Flip/Rotate are NOT in Inkscape's
// context menu — they live in its ARRANGE menu. This editor's menu adds
// them anyway (the stage brief names them, and every one maps to an
// existing command); the z-order labels follow the app's adjudicated
// LayersPanel vocabulary ("Bring to front" / …), not Inkscape's.
//
// MAPPING for this editor (the full implement/omit list is in the report):
//   implemented — Cut · Copy · Paste · Duplicate · Delete · the four
//     z-order actions · Flip horizontal/vertical · Rotate 90° CW/CCW ·
//     Reset rotation (the 6.14b command).
//   omitted — Clone, Group/Ungroup (the model is a FLAT shape list; no
//     group concept), Clip/Mask/Hide/Lock/Layers/Anchors (no such model
//     concepts), Select Same, dialog openers (the properties panel is
//     always visible), the Paste Options submenu (style/size variants).
//
// Applicability (6.14d — Model the Domain: read the feature core's map,
// never re-derive kind knowledge in the component):
//   - SHAPE_GEOMETRY_CAPABILITIES varies ONLY geometry-FIELD support
//     ("inputs" vs "readonly" — the panel's numeric fields). This menu
//     has NO geometry-field items (field editing lives in the properties
//     panel), and rotation/transform is UNIVERSAL per the map's own
//     contract (ShapeBase carries transform for every kind) — so a
//     readonly kind (path/polyline/polygon) flips, rotates, reorders,
//     duplicates and deletes exactly like an "inputs" kind. The table
//     below makes that decision explicit and total; a future kind-gated
//     item (vertex editing, §2.1.8) is the first to differentiate rows.
//   - MULTI-selection gets the common subset: the transform items
//     applicable to EVERY selected kind (the intersection). Today both
//     capability classes carry the same items, so the subset is the full
//     set — the intersection keeps mixed selections honest the day the
//     rows diverge. Flip/rotate pivot on the selection's union box
//     (selectionWorldBox — a single shape's union box is its own box, so
//     one code path covers both cases).
//   - Paste HIDES without a clipboard (Inkscape 1.2: "context menus no
//     longer contain functionality that is not available" — no greyed-out
//     items). Cut/Copy/Duplicate/Delete/z-order/transform never hide:
//     they all act on a live selection.
import {
  SHAPE_GEOMETRY_CAPABILITIES,
  type GeometryCapability,
  type Shape,
  type ShapeKind,
} from "@bluevoid/svg-editor"

// ---------------------------------------------------------------------------
// The item model
// ---------------------------------------------------------------------------

/** The menu's actions. Ids match the `reorder-shapes` action names where
 *  the menu item IS that command (to-front/forward/backward/to-back). */
export type CanvasMenuItemId =
  | "cut"
  | "copy"
  | "paste"
  | "duplicate"
  | "delete"
  | "to-front"
  | "forward"
  | "backward"
  | "to-back"
  | "flip-horizontal"
  | "flip-vertical"
  | "rotate-cw"
  | "rotate-ccw"
  | "reset-rotation"

/** What the component renders: item ids in display order, with
 *  `"separator"` between the Inkscape-style sections. */
export type CanvasMenuEntry = CanvasMenuItemId | "separator"

export interface CanvasMenuState {
  /** The selected shapes' kinds, in selection order. Empty = nothing
   *  selected (SvgCanvas never opens the menu then; the empty case is
   *  still defined so the function stays total). */
  readonly kinds: readonly ShapeKind[]
  /** A shape was copied or cut this session. */
  readonly hasClipboard: boolean
}

/** The transform items per capability class — IDENTICAL today on purpose
 *  (see the module header: the map's kind-varying dimension is
 *  geometry-FIELD support, which this menu does not offer; transform is
 *  universal per the map's contract). Total over GeometryCapability: a
 *  new class fails typecheck here until classified, like the map itself. */
const TRANSFORM_ITEMS_BY_CAPABILITY: Record<
  GeometryCapability,
  readonly CanvasMenuItemId[]
> = {
  inputs: [
    "flip-horizontal",
    "flip-vertical",
    "rotate-cw",
    "rotate-ccw",
    "reset-rotation",
  ],
  readonly: [
    "flip-horizontal",
    "flip-vertical",
    "rotate-cw",
    "rotate-ccw",
    "reset-rotation",
  ],
}

/** The transform items applicable to EVERY selected kind — the common
 *  subset (single selection: that kind's row; mixed: the intersection;
 *  no kinds: none). */
function selectedTransformItems(
  kinds: readonly ShapeKind[]
): readonly CanvasMenuItemId[] {
  let items: readonly CanvasMenuItemId[] | null = null
  for (const kind of kinds) {
    const row = TRANSFORM_ITEMS_BY_CAPABILITY[SHAPE_GEOMETRY_CAPABILITIES[kind]]
    items = items === null ? row : row.filter((item) => items?.includes(item))
  }
  return items ?? []
}

/** The menu's visible entries for a state — display order, sections
 *  separated. Pure: the component renders exactly what this returns. */
export function canvasMenuEntriesFor(
  state: CanvasMenuState
): readonly CanvasMenuEntry[] {
  if (state.kinds.length === 0) return []
  const entries: CanvasMenuEntry[] = ["cut", "copy"]
  if (state.hasClipboard) entries.push("paste")
  entries.push(
    "separator",
    "duplicate",
    "delete",
    "separator",
    "to-front",
    "forward",
    "backward",
    "to-back",
    "separator",
    ...selectedTransformItems(state.kinds)
  )
  return entries
}

// ---------------------------------------------------------------------------
// Fresh ids for menu-cloned shapes (Duplicate / Paste)
// ---------------------------------------------------------------------------

/**
 * Clone shapes with fresh, collision-free ids — the menu's id traffic in
 * PURE form (the S11 collision-safe discipline): "s1", "s2", … scanned
 * upward past every taken id (the live document's ids + ids already handed
 * out in this batch). Tool gestures keep SvgCanvas's dispenser; menu
 * actions use this scan — both stay collision-free against each other
 * because both skip LIVE ids at hand-out time (imported/restored documents
 * carry their own s1..sN ids, §4.2).
 */
export function withFreshIds(
  shapes: readonly Shape[],
  taken: ReadonlySet<string>
): Shape[] {
  const result: Shape[] = []
  const handedOut = new Set(taken)
  let next = 1
  for (const shape of shapes) {
    let id = `s${next}`
    while (handedOut.has(id)) {
      next += 1
      id = `s${next}`
    }
    handedOut.add(id)
    result.push({ ...shape, id })
  }
  return result
}
