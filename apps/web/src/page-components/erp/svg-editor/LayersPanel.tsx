// LayersPanel.tsx — the layers panel + z-order UI (step 6.8, stage S9;
// design: docs/svg-editor-plan.md §2.1.5 (rows #22/#23, P2) + §5.2 "Layers
// panel (P2)").
//
// The panel is PURE DERIVED UI: z-order IS document order (`shapes`, first =
// bottom — §2.1.5), so there is no layer state anywhere. Rows render in
// REVERSE DOCUMENT ORDER = top-first display (the panel's first row is the
// topmost shape), selection rides the ONE `selection` slice through the S5
// bridge (no second selection state — §2 #29 / S8 handoff note 3), and every
// mutation goes through the command bus's `reorder-shapes` command (undoable,
// boundary no-ops skip the stack push — S1-tested reducer).
//
// Two-way sync (§2.1.5): row click → `select([id])`, shift-click → toggle;
// the canvas's select tool / marquee write the SAME slice, and an effect
// scrolls the selected row into view when the selection arrives from
// elsewhere. Keyboard: rows are focusable (Enter/Space select), and each
// row's four z-order buttons are reachable by keyboard (revealed on hover
// AND focus — §5.4).
//
// Recorded S9 judgments (operator asleep — best judgment, undoable; the full
// list is in the commit body):
//   - scope is EXACTLY the §7-S9 row: top-first list + click/shift-click
//     two-way selection + four z-order buttons + empty hint. NO visibility
//     or lock affordances (the plan specifies none), NO drag-to-reorder
//     (§2.1.5 boundary: the four commands cover every position).
//   - a z-order button acts on the whole selection when the row's shape is
//     part of it (§2.1.5's multi-select rule) and on that row alone
//     otherwise — no hidden selection mutation either way. Buttons stop
//     propagation so a click never doubles as a row select (which would
//     replace a multi-selection).
//   - rows are `role="option"` inside a `role="listbox"` carrying
//     `aria-selected` — the repo's existing listbox pattern (Command.tsx's
//     `aria-selected:bg-accent` option rows) — so the plan's "aria-selected
//     styling" is literal, not a look-alike.
//   - the list is capped at max-h-56 with its own scroll: a long document
//     must not bury the properties panel, and that scroll container is what
//     makes the selection `scrollIntoView` meaningful.
//   - kind icons verified against the installed @tabler/icons-react 3.60.0
//     (§5.1 verification note): no generic polygon/path glyph ships, so
//     path uses the Bézier-handles icon, polyline the connected-segment
//     glyph and polygon a closed multi-sided one.
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top of the file (§5.3 convention).
import { useEffect, useMemo, useRef } from "react"
import {
  IconChartLine,
  IconChevronDown,
  IconChevronUp,
  IconChevronsDown,
  IconChevronsUp,
  IconCircle,
  IconHexagon,
  IconLine,
  IconSquare,
  IconVectorBezier,
} from "@tabler/icons-react"
import type {
  EditorState,
  EditorStoreFacade,
  ReorderAction,
  Shape,
} from "@bluevoid/svg-editor"

import Button from "@/components/ui/Button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/Tooltip"
import type TablerIconType from "@/types/TablerIconType"
import { cn } from "@/utils/cn"

import { useSvgEditorStore } from "./useSvgEditorStore"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed;
// the plan's adjudicated list verbatim)
// ---------------------------------------------------------------------------

const LAYERS_HEADING = "Layers"
const NO_SHAPES_HINT = "No shapes yet"
const BRING_TO_FRONT_LABEL = "Bring to front"
const BRING_FORWARD_LABEL = "Bring forward"
const SEND_BACKWARD_LABEL = "Send backward"
const SEND_TO_BACK_LABEL = "Send to back"

/** §2.1.5 — the six kind names, hard-coded English. */
const KIND_NAMES: Record<Shape["kind"], string> = {
  rect: "Rectangle",
  ellipse: "Ellipse",
  line: "Line",
  path: "Path",
  polyline: "Polyline",
  polygon: "Polygon",
}

// ---------------------------------------------------------------------------
// Kind icons — verified against the installed @tabler/icons-react 3.60.0
// ---------------------------------------------------------------------------

const KIND_ICONS: Record<Shape["kind"], TablerIconType> = {
  rect: IconSquare,
  ellipse: IconCircle,
  line: IconLine,
  path: IconVectorBezier,
  polyline: IconChartLine,
  polygon: IconHexagon,
}

// ---------------------------------------------------------------------------
// Z-order actions — the four `reorder-shapes` actions as row buttons, in
// visual order (up = toward the front, matching the top-first list).
// ---------------------------------------------------------------------------

const Z_ORDER_ACTIONS: readonly {
  action: ReorderAction
  label: string
  Icon: TablerIconType
}[] = [
  { action: "to-front", label: BRING_TO_FRONT_LABEL, Icon: IconChevronsUp },
  { action: "forward", label: BRING_FORWARD_LABEL, Icon: IconChevronUp },
  { action: "backward", label: SEND_BACKWARD_LABEL, Icon: IconChevronDown },
  { action: "to-back", label: SEND_TO_BACK_LABEL, Icon: IconChevronsDown },
]

// ---------------------------------------------------------------------------
// Bridge selectors (module-level PURE; snapshot references — S5 contract)
// ---------------------------------------------------------------------------

const selectShapes = (s: EditorState): readonly Shape[] => s.document.shapes
const selectSelection = (s: EditorState): readonly string[] => s.selection

export interface LayersPanelProps {
  /** The editor instance — created by the PAGE OWNER (§3.4 rule 1; S8
   *  handoff note 1 — the panel never creates a store). */
  facade: EditorStoreFacade
}

export function LayersPanel({ facade }: LayersPanelProps) {
  const shapes = useSvgEditorStore(facade.store, selectShapes)
  const selection = useSvgEditorStore(facade.store, selectSelection)

  // Top-first display = reverse document order (§2.1.5). Memoized over the
  // snapshot reference — stable until the document actually changes (the
  // bridge's object-selector pattern, §3.4 rule 2; PropertiesPanel precedent).
  const rows = useMemo(() => shapes.slice().reverse(), [shapes])
  const selected = useMemo(() => new Set(selection), [selection])

  // Two-way sync: bring the selected row into view when the selection
  // arrives from the canvas (a click on a shape buried under the panel's
  // scroll). `block: "nearest"` keeps it a no-op when the row is visible.
  const listRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const targetId = selection[0]
    const list = listRef.current
    if (targetId === undefined || list === null) return
    for (const el of list.querySelectorAll("[data-layer-id]")) {
      if (el.getAttribute("data-layer-id") === targetId) {
        el.scrollIntoView({ block: "nearest" })
        break
      }
    }
  }, [selection])

  /** Row click / Enter / Space: plain click selects ONLY this shape,
   *  shift-click toggles it in the selection (§2.1.3 — the panel calls the
   *  same `select(ids)` the canvas does; one slice, no second state). */
  const selectRow = (id: string, shift: boolean): void => {
    if (shift) {
      facade.commands.select(
        selected.has(id)
          ? selection.filter((selectedId) => selectedId !== id)
          : [...selection, id]
      )
      return
    }
    facade.commands.select([id])
  }

  /** One z-order button → `reorder-shapes` (undoable; ONE undo entry per
   *  action — the bus pushes the pre-command document, boundary no-ops are
   *  skipped by the reducer itself). */
  const dispatchReorder = (action: ReorderAction, id: string): void => {
    // §2.1.5 multi-select: the whole selection when the row is part of it
    // (relative order preserved by the reducer), this row alone otherwise.
    const ids = selected.has(id) ? selection : [id]
    facade.commands.dispatch({ type: "reorder-shapes", action, ids })
  }

  return (
    <section className="flex flex-col gap-2" aria-label={LAYERS_HEADING}>
      <h2 className="text-sm font-medium text-stone-950 dark:text-stone-200">
        {LAYERS_HEADING}
      </h2>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{NO_SHAPES_HINT}</p>
      ) : (
        // LOCAL provider — bare-host robustness (Toolbar precedent; the
        // /erp layout's own provider is irrelevant here).
        <TooltipProvider>
          <div
            ref={listRef}
            role="listbox"
            aria-label={LAYERS_HEADING}
            aria-multiselectable
            className="flex max-h-56 flex-col gap-0.5 overflow-y-auto"
          >
            {rows.map((shape) => {
              const isSelected = selected.has(shape.id)
              const KindIcon = KIND_ICONS[shape.kind]
              return (
                <div
                  key={shape.id}
                  role="option"
                  aria-selected={isSelected}
                  data-layer-id={shape.id}
                  tabIndex={0}
                  onClick={(event) => selectRow(shape.id, event.shiftKey)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault()
                      selectRow(shape.id, event.shiftKey)
                    }
                  }}
                  className={cn(
                    "group flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none",
                    "hover:bg-accent/60",
                    "aria-selected:bg-accent aria-selected:text-accent-foreground",
                    "focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none"
                  )}
                >
                  <KindIcon
                    className="h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {KIND_NAMES[shape.kind]}
                  </span>
                  {/* Revealed on hover AND keyboard focus (§2.1.5 a11y) —
                      opacity keeps them in the tab order and the a11y tree
                      while invisible, and `group-focus-within` makes them
                      visible the moment focus lands on one. */}
                  <div className="flex items-center opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                    {Z_ORDER_ACTIONS.map(({ action, label, Icon }) => (
                      <Tooltip key={action}>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            aria-label={label}
                            onClick={(event) => {
                              // Stop the row's select from firing too — a
                              // row click would REPLACE a multi-selection.
                              event.stopPropagation()
                              dispatchReorder(action, shape.id)
                            }}
                          >
                            <Icon className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{label}</TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </TooltipProvider>
      )}
    </section>
  )
}
