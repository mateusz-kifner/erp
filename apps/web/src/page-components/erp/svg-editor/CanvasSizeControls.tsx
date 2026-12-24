// CanvasSizeControls.tsx — the canvas-size setting (step 6.8, stage S7;
// design: docs/svg-editor-plan.md §5.2 "Canvas size setting": width/height
// number inputs + preset Select dispatching `set-canvas-size`).
//
// Lives in the page's right column — the §5.2 layout's "CANVAS (always)"
// section (always visible regardless of selection); S8's properties panel
// stacks ABOVE it and S9's layers panel above that.
//
// Commit semantics (recorded — §2.1.7's numeric-field discipline applied to
// the canvas size for consistency): commit on ENTER or BLUR, never per
// keystroke (per-keystroke would spam the undo stack with half-typed
// sizes); ESCAPE reverts the draft; empty/invalid input reverts silently.
// Out-of-range values are clamped by the BUS (`clampCanvasSize`, 16–8192,
// S1-tested) — one clamp authority, and the clamped value is what the
// bridge shows next render.
//
// The preset Select is fully controlled: value = the matching preset id or
// "" (Radix 2.1.1 shows the placeholder for "" — verified in the installed
// dist), so a hand-typed size reads "Custom" instead of lying.
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top of the file (§5.3 convention).
import { useState } from "react"
import {
  CANVAS_MAX_SIZE,
  CANVAS_MIN_SIZE,
  type EditorState,
  type EditorStoreFacade,
} from "@bluevoid/svg-editor"

import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Select"

import { useSvgEditorStore } from "./useSvgEditorStore"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

const CANVAS_HEADING = "Canvas"
const WIDTH_LABEL = "Width"
const HEIGHT_LABEL = "Height"
const PRESET_LABEL = "Preset"
const CUSTOM_PRESET_LABEL = "Custom"

// ---------------------------------------------------------------------------
// Presets (§5.2, recorded: 800×600, 1280×720, 1920×1080, 794×1123 ≈
// A4@96dpi)
// ---------------------------------------------------------------------------

const CANVAS_PRESETS = [
  { id: "800x600", label: "800 × 600", width: 800, height: 600 },
  { id: "1280x720", label: "1280 × 720", width: 1280, height: 720 },
  { id: "1920x1080", label: "1920 × 1080", width: 1920, height: 1080 },
  { id: "a4-96dpi", label: "794 × 1123 (A4 @96dpi)", width: 794, height: 1123 },
] as const

// ---------------------------------------------------------------------------
// Bridge selector (module-level PURE; returns a reference INSIDE the
// snapshot — S5 contract)
// ---------------------------------------------------------------------------

const selectCanvas = (s: EditorState) => s.document.canvas

const WIDTH_INPUT_ID = "svg-editor-canvas-width"
const HEIGHT_INPUT_ID = "svg-editor-canvas-height"

export interface CanvasSizeControlsProps {
  /** The editor instance — created by the PAGE OWNER (§3.4 rule 1). */
  facade: EditorStoreFacade
}

export function CanvasSizeControls({ facade }: CanvasSizeControlsProps) {
  const canvas = useSvgEditorStore(facade.store, selectCanvas)
  // Draft state per axis: null = not editing (the input shows the store
  // value); a string = mid-typing (commit only on Enter/blur — recorded).
  const [widthDraft, setWidthDraft] = useState<string | null>(null)
  const [heightDraft, setHeightDraft] = useState<string | null>(null)

  const clearDrafts = (): void => {
    setWidthDraft(null)
    setHeightDraft(null)
  }

  const commitAxis = (axis: "width" | "height"): void => {
    const draft = axis === "width" ? widthDraft : heightDraft
    if (draft === null) return // not editing — blur without a change
    const trimmed = draft.trim()
    const parsed = trimmed === "" ? Number.NaN : Number(trimmed)
    if (!Number.isFinite(parsed)) {
      clearDrafts() // invalid/empty → revert silently (§2.1.7 discipline)
      return
    }
    facade.commands.dispatch({
      type: "set-canvas-size",
      width: axis === "width" ? parsed : canvas.width,
      height: axis === "height" ? parsed : canvas.height,
    })
    clearDrafts() // the bridge re-renders the (bus-clamped) truth
  }

  const numberField = (
    axis: "width" | "height",
    id: string,
    label: string,
    value: number,
    draft: string | null,
    setDraft: (v: string | null) => void
  ) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} label={label} />
      <Input
        id={id}
        type="number"
        min={CANVAS_MIN_SIZE}
        max={CANVAS_MAX_SIZE}
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commitAxis(axis)
          } else if (e.key === "Escape") {
            clearDrafts() // revert the draft to the committed value
          }
        }}
        onBlur={() => commitAxis(axis)}
      />
    </div>
  )

  const matchedPreset = CANVAS_PRESETS.find(
    (p) => p.width === canvas.width && p.height === canvas.height
  )

  return (
    <section className="flex flex-col gap-3" aria-label={CANVAS_HEADING}>
      <h2 className="text-sm font-medium text-stone-950 dark:text-stone-200">
        {CANVAS_HEADING}
      </h2>
      <div className="grid grid-cols-2 gap-2">
        {numberField(
          "width",
          WIDTH_INPUT_ID,
          WIDTH_LABEL,
          canvas.width,
          widthDraft,
          setWidthDraft
        )}
        {numberField(
          "height",
          HEIGHT_INPUT_ID,
          HEIGHT_LABEL,
          canvas.height,
          heightDraft,
          setHeightDraft
        )}
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="svg-editor-canvas-preset" label={PRESET_LABEL} />
        <Select
          value={matchedPreset?.id ?? ""}
          onValueChange={(id) => {
            const preset = CANVAS_PRESETS.find((p) => p.id === id)
            if (preset !== undefined) {
              facade.commands.dispatch({
                type: "set-canvas-size",
                width: preset.width,
                height: preset.height,
              })
            }
          }}
        >
          <SelectTrigger id="svg-editor-canvas-preset" className="h-9">
            <SelectValue placeholder={CUSTOM_PRESET_LABEL} />
          </SelectTrigger>
          <SelectContent>
            {CANVAS_PRESETS.map((preset) => (
              <SelectItem key={preset.id} value={preset.id}>
                {preset.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </section>
  )
}
