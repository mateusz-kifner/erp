// Toolbar.tsx — the editor toolbar (step 6.8, stage S7; design:
// docs/svg-editor-plan.md §5.2 + §2.1.2).
//
// The tool buttons render from `registry.list()` (§3.5 — "the toolbar maps
// registry.list()", §5.2 "the UI never hardcodes tools"): the tool list is
// the extensibility seam made visible in the UI (decision 5). The icon map
// below is a UI-side id→icon lookup with a fallback for plugin-registered
// tools — it never decides WHICH tools exist (the registry does).
//
// Clusters (§5.2): tools │ undo/redo │ grid/snap view cluster. Zoom lives
// in the canvas corner cluster (SvgCanvas), NOT here (§2.1.1).
//
// State flows through the bridge hook only (S5): per-slice module-level
// selectors (activeToolId, canUndo, canRedo, showGrid, snapEnabled), so a
// tool switch re-renders the pressed state without touching the undo/redo
// buttons, and vice versa.
//
// Recorded S7 judgments (operator asleep — best judgment, undoable; all in
// the commit body):
//   - Button (ghost inactive / secondary active) + aria-pressed + tooltip +
//     accessible name (§5.2's active-tool pattern); grid/snap use the SAME
//     pattern (§2.1.2 offers "Toggle OR Button aria-pressed — match the
//     toolbar's active-tool pattern"; the Button pattern wins — one
//     pattern across the whole bar).
//   - Stale activeToolId fallback (S3 handoff: "the store does not defend
//     this by design"): a host-level EFFECT normalizes an active id whose
//     tool was unregistered at runtime to the FIRST registered tool — the
//     handoff's named fallback. An effect, never a render-phase write
//     (render purity, §3.4 rule 3), and display never diverges from the
//     canvas behavior (both read the same normalized snapshot).
//   - A LOCAL TooltipProvider wraps the bar (the /erp layout mounts one, a
//     bare test host would not; nesting is legal — the S6 SvgCanvas
//     cluster precedent).
//   - Icon map keyed by tool id with a generic fallback (plugin tools get
//     the fallback until the map grows — additive, zero core changes).
//     Icon names verified against @tabler/icons-react 3.60.0 (§5.1).
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top of the file (§5.3 convention).
import { useEffect } from "react"
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconCircle,
  IconGridPattern,
  IconLine,
  IconMouse,
  IconMagnet,
  IconSquare,
  IconTools,
} from "@tabler/icons-react"
import type {
  EditorState,
  EditorStoreFacade,
  ToolRegistry,
} from "@bluevoid/svg-editor"

import Button from "@/components/ui/Button"
import { Separator } from "@/components/ui/Separator"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/Tooltip"
import type TablerIconType from "@/types/TablerIconType"

import { useSvgEditorStore } from "./useSvgEditorStore"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

const UNDO_LABEL = "Undo"
const REDO_LABEL = "Redo"
const GRID_LABEL = "Grid"
const SNAPPING_LABEL = "Snapping"
const TOOLBAR_ARIA_LABEL = "SVG editor toolbar"

// ---------------------------------------------------------------------------
// UI-side lookups (never decide WHICH tools exist — the registry does)
// ---------------------------------------------------------------------------

/** Tool id → icon for the four v1 tools (§5.1, verified on 3.60.0). */
const TOOL_ICONS: Record<string, TablerIconType> = {
  select: IconMouse,
  rect: IconSquare,
  ellipse: IconCircle,
  line: IconLine,
}

/** Fallback icon for plugin-registered tools (additive seam, §3.5). */
const FALLBACK_TOOL_ICON: TablerIconType = IconTools

// ---------------------------------------------------------------------------
// Bridge selectors (module-level PURE, S5 contract: primitives / refs from
// INSIDE the snapshot — per-slice subscriptions, no phantom renders)
// ---------------------------------------------------------------------------

const selectActiveToolId = (s: EditorState): string => s.activeToolId
const selectCanUndo = (s: EditorState): boolean => s.canUndo
const selectCanRedo = (s: EditorState): boolean => s.canRedo
const selectShowGrid = (s: EditorState): boolean => s.view.showGrid
const selectSnapEnabled = (s: EditorState): boolean => s.view.snapEnabled

export interface ToolbarProps {
  /** The editor instance — created by the PAGE OWNER (§3.4 rule 1). */
  facade: EditorStoreFacade
  /** The tool registry — `list()` is the toolbar's only tool source. */
  registry: ToolRegistry
}

export function Toolbar({ facade, registry }: ToolbarProps) {
  const activeToolId = useSvgEditorStore(facade.store, selectActiveToolId)
  const canUndo = useSvgEditorStore(facade.store, selectCanUndo)
  const canRedo = useSvgEditorStore(facade.store, selectCanRedo)
  const showGrid = useSvgEditorStore(facade.store, selectShowGrid)
  const snapEnabled = useSvgEditorStore(facade.store, selectSnapEnabled)

  const tools = registry.list()

  // S3 handoff fallback: an activeToolId naming an UNREGISTERED tool (a
  // plugin unregistering at runtime — the store does not defend this by
  // design) normalizes to the first registered tool. Effect, not render.
  useEffect(() => {
    if (registry.get(activeToolId) === undefined) {
      const first = registry.list()[0]
      if (first !== undefined) facade.commands.setTool(first.id)
    }
  }, [facade, registry, activeToolId])

  return (
    // LOCAL provider — bare-host robustness (recorded; nesting is legal).
    <TooltipProvider>
      <div
        role="toolbar"
        aria-label={TOOLBAR_ARIA_LABEL}
        className="flex items-center gap-1 border-b bg-card px-2 py-1.5"
      >
        {tools.map((tool) => {
          const Icon = TOOL_ICONS[tool.id] ?? FALLBACK_TOOL_ICON
          const active = tool.id === activeToolId
          return (
            <Tooltip key={tool.id}>
              <TooltipTrigger asChild>
                <Button
                  variant={active ? "secondary" : "ghost"}
                  size="icon"
                  aria-pressed={active}
                  aria-label={tool.name}
                  onClick={() => facade.commands.setTool(tool.id)}
                >
                  <Icon className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{tool.name}</TooltipContent>
            </Tooltip>
          )
        })}

        <Separator orientation="vertical" className="mx-1 h-6" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={UNDO_LABEL}
              disabled={!canUndo}
              onClick={() => facade.commands.undo()}
            >
              <IconArrowBackUp className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{UNDO_LABEL}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={REDO_LABEL}
              disabled={!canRedo}
              onClick={() => facade.commands.redo()}
            >
              <IconArrowForwardUp className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{REDO_LABEL}</TooltipContent>
        </Tooltip>

        <Separator orientation="vertical" className="mx-1 h-6" />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={showGrid ? "secondary" : "ghost"}
              size="icon"
              aria-pressed={showGrid}
              aria-label={GRID_LABEL}
              onClick={() => facade.commands.setView({ showGrid: !showGrid })}
            >
              <IconGridPattern className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{GRID_LABEL}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={snapEnabled ? "secondary" : "ghost"}
              size="icon"
              aria-pressed={snapEnabled}
              aria-label={SNAPPING_LABEL}
              onClick={() =>
                facade.commands.setView({ snapEnabled: !snapEnabled })
              }
            >
              <IconMagnet className="h-4 w-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{SNAPPING_LABEL}</TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  )
}
