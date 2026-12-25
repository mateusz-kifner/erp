// Announcer.tsx — the screen-reader announcement regions (step 6.8, stage
// S11; design: docs/svg-editor-plan.md §5.4 a11y row: "an
// aria-live='polite' region announces selection changes (shape kind + size,
// hard-coded English template) and tool switches").
//
// Recorded S11 judgments (operator asleep — best judgment, undoable; all
// also in the commit body):
//   - TWO sr-only aria-live="polite" regions, not one: a single region
//     would let a tool-switch message REPLACE a pending selection message
//     (and vice versa) mid-gesture — separate channels cannot squash each
//     other. sr-only = visually hidden, still in the a11y tree.
//   - Templates (§5.4's "kind + size", §10 entry 17 hard-coded English):
//     single selection "{Kind} selected, {w} by {h}"; multi "{count}
//     shapes selected"; empty selection "" (silence — announcing "nothing
//     selected" on every Escape would be noise); tool switches "{name}
//     tool" (the registry's display name — one source, no second map).
//   - Size comes from shapeWorldBox (the WORLD AABB — transform-aware, so
//     a scaled/moved imported shape announces its real footprint) and is
//     rounded with round3 — the shared formatting authority (renderer).
//   - KIND_NAMES copied from LayersPanel per the §5.3 per-file-constants
//     convention (each file owns its literals; a shared map was rejected —
//     the convention is deliberate duplication for a mechanical i18n pass).
//   - Polite coalescing handles gesture chattiness (recorded): a drag/marquee
//     commits many selection changes; aria-live="polite" queues at the
//     screen reader's pace instead of interrupting the user mid-utterance.
//   - NO role="status": aria-live="polite" already IS the implicit status
//     role — adding both double-announces on some screen readers.
//   - The regions render STATIC text from a module-level pure identity
//     selector (the S5 contract — stable reference, §3.4 rule 3: render
//     bodies stay pure). Initial content mounts silently: a live region
//     announces CHANGES, never its first paint.
//
// i18n: REMOVED by operator decision — hard-coded English (§5.3).
import { shapeWorldBox } from "@bluevoid/svg-editor"
import type {
  EditorState,
  EditorStoreFacade,
  Shape,
  ToolRegistry,
} from "@bluevoid/svg-editor"

import { round3 } from "./renderer"
import { useSvgEditorStore } from "./useSvgEditorStore"

/** §2.1.5 — the six kind names (copied per the §5.3 per-file convention). */
const KIND_NAMES: Record<Shape["kind"], string> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  path: "Path",
  polyline: "Polyline",
  polygon: "Polygon",
}

/**
 * The bridge's state selector — module-level PURE identity (same contract
 * as SvgCanvas's): both messages slice ACROSS document + selection + tool,
 * so the component subscribes to the whole snapshot and derives text in
 * the render body (pure — no side effects, §3.4 rule 3).
 */
const selectState = (s: EditorState): EditorState => s

/** §5.4 selection template — "" (silence) when nothing is selected. */
function selectionMessage(state: EditorState): string {
  const selection = state.selection
  if (selection.length === 0) return ""
  if (selection.length > 1) return `${selection.length} shapes selected`
  const id = selection[0]
  const shape = state.document.shapes.find((s) => s.id === id)
  if (shape === undefined) return "" // pruned selection — stay silent
  const box = shapeWorldBox(shape)
  return `${KIND_NAMES[shape.kind]} selected, ${round3(box.width)} by ${round3(
    box.height
  )}`
}

export interface AnnouncerProps {
  /** The editor instance — created by the PAGE OWNER (§3.4 rule 1). */
  facade: EditorStoreFacade
  /** The tool registry — the tool message's name source (§3.5). */
  registry: ToolRegistry
}

export function Announcer({ facade, registry }: AnnouncerProps) {
  const state = useSvgEditorStore(facade.store, selectState)
  const selection = selectionMessage(state)
  const toolName = registry.get(state.activeToolId)?.name
  const tool = toolName === undefined ? "" : `${toolName} tool`

  return (
    <>
      <div aria-live="polite" className="sr-only">
        {selection}
      </div>
      <div aria-live="polite" className="sr-only">
        {tool}
      </div>
    </>
  )
}
