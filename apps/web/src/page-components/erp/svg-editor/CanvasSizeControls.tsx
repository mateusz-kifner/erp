// CanvasSizeControls.tsx — the canvas-size setting (step 6.8, stage S7;
// design: docs/svg-editor-plan.md §5.2 "Canvas size setting": width/height
// number inputs + preset Select dispatching `set-canvas-size`).
//
// TODO 6.14c placement: the component is UNCHANGED inside, but its home moved
// — PropertiesPanel delegates to it when NOTHING is selected (the §5.2
// "CANVAS (always)" section is retired: canvas settings appear only without
// a selection). It still owns the whole canvas-settings stack: size + the
// 6.14a appearance rows.
//
// TODO 6.14a: the section carries the CANVAS APPEARANCE settings — the
// background color (document paint, `set-canvas-background`, undoable +
// draft-persisted with the document) and the checkerboard transparency
// visualization (view flag, `setView`, not undoable like showGrid). They live
// HERE — the canvas-settings home (recorded: the toolbar's view cluster stays
// untouched).
//
// Commit semantics (recorded — §2.1.7's numeric-field discipline applied to
// the canvas size for consistency): commit on ENTER or BLUR, never per
// keystroke (per-keystroke would spam the undo stack with half-typed
// sizes); ESCAPE reverts the draft; empty/invalid input reverts silently.
// Out-of-range values are clamped by the BUS (`clampCanvasSize`, 16–8192,
// S1-tested) — one clamp authority, and the clamped value is what the
// bridge shows next render.
//
// The background color row follows the same discipline: the native color
// input's drag is LIVE (transient dispatch, one undo entry per scrub,
// closed by endGesture on blur); the hex input commits on Enter/blur;
// None clears to no-fill. (Recorded judgment: a native color input instead
// of the fill/stroke kit popover — background has no opacity row to bind,
// and the kit popover's alpha channel would need a second Style-shaped
// target; the hex input + None cover precision and transparency.)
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
import tinycolor2 from "tinycolor2"
import {
  CANVAS_MAX_SIZE,
  CANVAS_MIN_SIZE,
  type EditorState,
  type EditorStoreFacade,
} from "@bluevoid/svg-editor"

import Button from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Select"
import { Switch } from "@/components/ui/Switch"

import { useSvgEditorStore } from "./useSvgEditorStore"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

const CANVAS_HEADING = "Canvas"
const WIDTH_LABEL = "Width"
const HEIGHT_LABEL = "Height"
const PRESET_LABEL = "Preset"
const CUSTOM_PRESET_LABEL = "Custom"

/** TODO 6.14a — canvas appearance rows. */
const BACKGROUND_LABEL = "Background"
const BACKGROUND_COLOR_ARIA = "Background color"
const BACKGROUND_NONE_ARIA = "Set background to none"
const CHECKERBOARD_LABEL = "Checkerboard"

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
const selectShowCheckerboard = (s: EditorState) => s.view.showCheckerboard

const WIDTH_INPUT_ID = "svg-editor-canvas-width"
const HEIGHT_INPUT_ID = "svg-editor-canvas-height"
/** TODO 6.14a — canvas appearance control ids. */
const BACKGROUND_COLOR_INPUT_ID = "svg-editor-canvas-background-color"
const BACKGROUND_HEX_INPUT_ID = "svg-editor-canvas-background-hex"
const CHECKERBOARD_SWITCH_ID = "svg-editor-canvas-checkerboard"

export interface CanvasSizeControlsProps {
  /** The editor instance — created by the PAGE OWNER (§3.4 rule 1). */
  facade: EditorStoreFacade
}

export function CanvasSizeControls({ facade }: CanvasSizeControlsProps) {
  const canvas = useSvgEditorStore(facade.store, selectCanvas)
  const showCheckerboard = useSvgEditorStore(
    facade.store,
    selectShowCheckerboard
  )
  // Draft state per axis: null = not editing (the input shows the store
  // value); a string = mid-typing (commit only on Enter/blur — recorded).
  const [widthDraft, setWidthDraft] = useState<string | null>(null)
  const [heightDraft, setHeightDraft] = useState<string | null>(null)
  // Hex draft for the background row — same Enter/blur discipline (§2.1.7).
  const [backgroundDraft, setBackgroundDraft] = useState<string | null>(null)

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

  // -- TODO 6.14a: canvas appearance commits ------------------------------------

  /** Background paint commit (discrete — one undo entry, §2.1.7 belt). */
  const commitBackground = (background: string | null): void => {
    facade.commands.endGesture()
    facade.commands.dispatch({ type: "set-canvas-background", background })
  }

  /** Native color input drag — LIVE: transient coalescing keeps it ONE undo
   *  entry per scrub; blur closes the window (endGesture is a no-op when
   *  none is open). */
  const liveBackground = (color: string): void => {
    facade.commands.dispatch(
      { type: "set-canvas-background", background: color },
      { transient: true }
    )
  }

  const commitBackgroundHex = (): void => {
    if (backgroundDraft === null) return // not editing — blur without a change
    const trimmed = backgroundDraft.trim()
    const parsed = trimmed === "" ? null : tinycolor2(trimmed)
    if (parsed === null || !parsed.isValid()) {
      setBackgroundDraft(null) // invalid/empty → revert silently
      return
    }
    // Alpha-aware serialization: toHexString() SILENTLY DROPS alpha, which
    // would make the checkerboard useless for its stated purpose (showing
    // transparency). Opaque → #rrggbb; translucent → #rrggbbaa (valid CSS
    // color; the model field is a plain string — model.ts TODO 6.14a).
    commitBackground(
      parsed.getAlpha() < 1 ? parsed.toHex8String() : parsed.toHexString()
    )
    setBackgroundDraft(null)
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

      {/* TODO 6.14a — canvas appearance: background paint + the checkerboard
          transparency visualization. */}
      <div className="flex flex-col gap-1">
        <Label htmlFor={BACKGROUND_HEX_INPUT_ID} label={BACKGROUND_LABEL} />
        <div className="flex items-center gap-1.5">
          <input
            id={BACKGROUND_COLOR_INPUT_ID}
            type="color"
            aria-label={BACKGROUND_COLOR_ARIA}
            className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1"
            // The native picker is opaque-only (#rrggbb): a translucent paint
            // (#rrggbbaa) shows its opaque prefix here; the first drag replaces
            // the paint with the chosen opaque color. slice(0,7) is a no-op for
            // 6-digit values, and commits are always tinycolor-normalized.
            value={canvas.background?.slice(0, 7) ?? "#ffffff"}
            onChange={(e) => liveBackground(e.target.value)}
            onBlur={() => facade.commands.endGesture()}
          />
          <Input
            id={BACKGROUND_HEX_INPUT_ID}
            type="text"
            className="h-9 min-w-0 flex-1 font-mono"
            value={backgroundDraft ?? canvas.background ?? ""}
            onChange={(e) => setBackgroundDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                commitBackgroundHex()
              } else if (e.key === "Escape") {
                setBackgroundDraft(null) // revert the draft
              }
            }}
            onBlur={commitBackgroundHex}
            spellCheck={false}
            autoComplete="off"
          />
          <Button
            variant="ghost"
            size="sm"
            className="h-9 shrink-0"
            aria-label={BACKGROUND_NONE_ARIA}
            onClick={() => commitBackground(null)}
          >
            None
          </Button>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2">
        <Label
          htmlFor={CHECKERBOARD_SWITCH_ID}
          label={CHECKERBOARD_LABEL}
        />
        <Switch
          id={CHECKERBOARD_SWITCH_ID}
          checked={showCheckerboard}
          onCheckedChange={(checked) =>
            facade.commands.setView({ showCheckerboard: checked })
          }
        />
      </div>
    </section>
  )
}
