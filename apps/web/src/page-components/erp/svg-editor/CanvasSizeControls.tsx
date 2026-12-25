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
// background paint (document paint, `set-canvas-background`, undoable +
// draft-persisted with the document) and the checkerboard transparency
// visualization (view flag, `setView`, not undoable like showGrid). They live
// HERE — the canvas-settings home (recorded: the toolbar's view cluster stays
// untouched).
//
// TODO 6.14f: the background row grew a TYPE selector (None / Color /
// Gradient / Image) over the S5 color controls. The background is the model's
// discriminated union, so each type reveals its own controls: Color keeps the
// S5 swatch + hex; Gradient adds an angle field + two stop swatches; Image
// adds a file picker + a fit selector. Selecting a type dispatches the matching
// `set-canvas-background` variant (undoable); the color/stop swatches scrub
// LIVE (transient, one undo entry per scrub — the S5 pattern), the angle and
// hex commit on Enter/blur (§2.1.7 discipline). Selecting "Image" opens the
// file picker directly (a controlled Select must never show a type the document
// doesn't hold — cancelling leaves the background untouched).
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
// closed by endGesture on blur); the hex input commits on Enter/blur.
// (Recorded judgment: a native color input instead of the fill/stroke kit
// popover — background has no opacity row to bind, and the kit popover's
// alpha channel would need a second Style-shaped target; the hex input
// covers precision and transparency.)
//
// The preset Select is fully controlled: value = the matching preset id or
// "" (Radix 2.1.1 shows the placeholder for "" — verified in the installed
// dist), so a hand-typed size reads "Custom" instead of lying.
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top of the file (§5.3 convention).
import { useRef, useState } from "react"
import tinycolor2 from "tinycolor2"
import {
  CANVAS_MAX_SIZE,
  CANVAS_MIN_SIZE,
  type CanvasBackground,
  type CanvasImageFit,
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

/** TODO 6.14a/6.14f — canvas appearance rows. */
const BACKGROUND_LABEL = "Background"
const BACKGROUND_COLOR_ARIA = "Background color"
const CHECKERBOARD_LABEL = "Checkerboard"

/** TODO 6.14f — background type selector + per-type controls. */
const BACKGROUND_TYPE_NONE = "none"
const BACKGROUND_TYPE_COLOR = "color"
const BACKGROUND_TYPE_GRADIENT = "gradient"
const BACKGROUND_TYPE_IMAGE = "image"
const BACKGROUND_TYPE_NONE_LABEL = "None"
const BACKGROUND_TYPE_COLOR_LABEL = "Color"
const BACKGROUND_TYPE_GRADIENT_LABEL = "Gradient"
const BACKGROUND_TYPE_IMAGE_LABEL = "Image"
const GRADIENT_ANGLE_LABEL = "Angle"
const GRADIENT_FROM_ARIA = "Gradient start color"
const GRADIENT_TO_ARIA = "Gradient end color"
const IMAGE_CHANGE_LABEL = "Change image…"
const IMAGE_FIT_LABEL = "Fit"
const IMAGE_FIT_COVER_LABEL = "Cover"
const IMAGE_FIT_CONTAIN_LABEL = "Contain"
const IMAGE_FIT_STRETCH_LABEL = "Stretch"

/**
 * Defaults for a freshly-chosen background type (recorded judgments):
 *  - color → opaque white (the paper default; the swatch/hex appear at once
 *    so the user picks immediately),
 *  - gradient → a neutral grayscale white→black ramp, top→bottom (90°) —
 *    obviously a gradient, no invented brand colors,
 *  - image → "cover" (the CSS background-image convention; fills, crops).
 */
const DEFAULT_COLOR = "#ffffff"
const DEFAULT_GRADIENT_ANGLE = 90
const DEFAULT_GRADIENT_FROM = "#ffffff"
const DEFAULT_GRADIENT_TO = "#000000"
const DEFAULT_IMAGE_FIT: CanvasImageFit = "cover"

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
/** TODO 6.14a/6.14f — canvas appearance control ids. */
const BACKGROUND_TYPE_SELECT_ID = "svg-editor-canvas-background-type"
const BACKGROUND_COLOR_INPUT_ID = "svg-editor-canvas-background-color"
const BACKGROUND_HEX_INPUT_ID = "svg-editor-canvas-background-hex"
const GRADIENT_ANGLE_INPUT_ID = "svg-editor-canvas-background-angle"
const GRADIENT_FROM_INPUT_ID = "svg-editor-canvas-background-gradient-from"
const GRADIENT_TO_INPUT_ID = "svg-editor-canvas-background-gradient-to"
const IMAGE_BUTTON_ID = "svg-editor-canvas-background-image-button"
const IMAGE_INPUT_ID = "svg-editor-canvas-background-image"
const IMAGE_FIT_SELECT_ID = "svg-editor-canvas-background-image-fit"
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
  // Gradient angle draft (TODO 6.14f) — same Enter/blur discipline.
  const [angleDraft, setAngleDraft] = useState<string | null>(null)
  // The hidden file input for the image background. ALWAYS mounted (outside
  // the conditional per-type controls) so the type Select can trigger it even
  // when the current background is not yet an image.
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Narrow the discriminated union once: the type Select's value and each
  // per-type control's inputs read from these, never re-probing `kind`.
  const background = canvas.background ?? null
  const colorBackground = background?.kind === "color" ? background : null
  const gradientBackground =
    background?.kind === "gradient" ? background : null
  const imageBackground = background?.kind === "image" ? background : null
  const backgroundType = background?.kind ?? BACKGROUND_TYPE_NONE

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

  // -- TODO 6.14a/6.14f: canvas appearance commits ----------------------------

  /** Background paint commit (discrete — one undo entry, §2.1.7 belt). The
   *  payload is the model's union (color/gradient/image) or null (no-fill). */
  const commitBackground = (next: CanvasBackground | null): void => {
    facade.commands.endGesture()
    facade.commands.dispatch({ type: "set-canvas-background", background: next })
  }

  /** Native color input drag — LIVE: transient coalescing keeps it ONE undo
   *  entry per scrub; blur closes the window (endGesture is a no-op when
   *  none is open). */
  const liveBackground = (color: string): void => {
    facade.commands.dispatch(
      { type: "set-canvas-background", background: { kind: "color", color } },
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
    commitBackground({
      kind: "color",
      color:
        parsed.getAlpha() < 1 ? parsed.toHex8String() : parsed.toHexString(),
    })
    setBackgroundDraft(null)
  }

  // -- TODO 6.14f: background type switching ----------------------------------

  /**
   * The type Select commits the matching union variant. "None" clears;
   * "Color"/"Gradient" seed a default (preserving an existing same-kind value
   * so re-opening the picker doesn't reset a chosen color/angle); "Image"
   * opens the file picker DIRECTLY — a controlled Select must never show a
   * type the document doesn't hold, so nothing is committed until a file is
   * actually chosen (a cancelled pick leaves the background untouched and the
   * Select snaps back on the next render).
   */
  const onBackgroundTypeChange = (value: string): void => {
    if (value === BACKGROUND_TYPE_NONE) {
      commitBackground(null)
    } else if (value === BACKGROUND_TYPE_COLOR) {
      commitBackground({
        kind: "color",
        color: colorBackground?.color ?? DEFAULT_COLOR,
      })
    } else if (value === BACKGROUND_TYPE_GRADIENT) {
      commitBackground({
        kind: "gradient",
        angle: gradientBackground?.angle ?? DEFAULT_GRADIENT_ANGLE,
        from: gradientBackground?.from ?? DEFAULT_GRADIENT_FROM,
        to: gradientBackground?.to ?? DEFAULT_GRADIENT_TO,
      })
    } else if (value === BACKGROUND_TYPE_IMAGE) {
      fileInputRef.current?.click()
    }
  }

  /** FileReader → data URI → an image background (self-contained; the ~33%
   *  base64 bloat + localStorage quota tradeoff is recorded in the model).
   *  Preserves an existing fit, else "cover". Resets the input so re-picking
   *  the SAME file re-fires onChange. */
  const onImageFile = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const input = e.target
    const file = input.files?.[0]
    if (file === undefined) return // cancelled — leave the background alone
    const reader = new FileReader()
    reader.onload = () => {
      const src = typeof reader.result === "string" ? reader.result : null
      if (src === null) return
      commitBackground({
        kind: "image",
        src,
        fit: imageBackground?.fit ?? DEFAULT_IMAGE_FIT,
      })
    }
    reader.readAsDataURL(file)
    input.value = ""
  }

  /** A gradient stop swatch drag — LIVE (transient, one undo entry per scrub),
   *  mirroring the color row. The other stop + angle are preserved. */
  const liveGradientStop = (which: "from" | "to", color: string): void => {
    if (gradientBackground === null) return
    facade.commands.dispatch(
      {
        type: "set-canvas-background",
        background: {
          kind: "gradient",
          angle: gradientBackground.angle,
          from: which === "from" ? color : gradientBackground.from,
          to: which === "to" ? color : gradientBackground.to,
        },
      },
      { transient: true }
    )
  }

  /** Gradient angle commit — Enter/blur (§2.1.7). The bus folds the angle into
   *  [0, 360), so any typed value is normalized on store. */
  const commitAngle = (): void => {
    if (angleDraft === null) return
    const trimmed = angleDraft.trim()
    const parsed = trimmed === "" ? Number.NaN : Number(trimmed)
    if (!Number.isFinite(parsed) || gradientBackground === null) {
      setAngleDraft(null) // invalid/empty or no gradient → revert silently
      return
    }
    commitBackground({
      kind: "gradient",
      angle: parsed,
      from: gradientBackground.from,
      to: gradientBackground.to,
    })
    setAngleDraft(null)
  }

  /** Image fit selector — discrete commit (one undo entry), preserving src. */
  const onFitChange = (value: string): void => {
    if (imageBackground === null) return
    commitBackground({
      kind: "image",
      src: imageBackground.src,
      fit: value as CanvasImageFit,
    })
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

      {/* TODO 6.14a/6.14f — canvas appearance: the background TYPE selector
          (None / Color / Gradient / Image) over the model's discriminated
          union, then the per-type controls for whichever kind the document
          currently holds. The checkerboard visualization sits below. */}
      <div className="flex flex-col gap-1">
        <Label htmlFor={BACKGROUND_TYPE_SELECT_ID} label={BACKGROUND_LABEL} />
        <Select value={backgroundType} onValueChange={onBackgroundTypeChange}>
          <SelectTrigger id={BACKGROUND_TYPE_SELECT_ID} className="h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={BACKGROUND_TYPE_NONE}>
              {BACKGROUND_TYPE_NONE_LABEL}
            </SelectItem>
            <SelectItem value={BACKGROUND_TYPE_COLOR}>
              {BACKGROUND_TYPE_COLOR_LABEL}
            </SelectItem>
            <SelectItem value={BACKGROUND_TYPE_GRADIENT}>
              {BACKGROUND_TYPE_GRADIENT_LABEL}
            </SelectItem>
            <SelectItem value={BACKGROUND_TYPE_IMAGE}>
              {BACKGROUND_TYPE_IMAGE_LABEL}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Color kind: the S5 swatch + hex row. The native picker is opaque-only
          (#rrggbb): a translucent paint (#rrggbbaa) shows its opaque prefix
          here; the first drag replaces the paint with the chosen opaque color.
          slice(0,7) is a no-op for 6-digit values, and commits are always
          tinycolor-normalized. */}
      {backgroundType === BACKGROUND_TYPE_COLOR && colorBackground !== null && (
        <div className="flex items-center gap-1.5">
          <input
            id={BACKGROUND_COLOR_INPUT_ID}
            type="color"
            aria-label={BACKGROUND_COLOR_ARIA}
            className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1"
            value={colorBackground.color.slice(0, 7)}
            onChange={(e) => liveBackground(e.target.value)}
            onBlur={() => facade.commands.endGesture()}
          />
          <Input
            id={BACKGROUND_HEX_INPUT_ID}
            type="text"
            className="h-9 min-w-0 flex-1 font-mono"
            value={backgroundDraft ?? colorBackground.color}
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
        </div>
      )}

      {/* Gradient kind: start swatch + angle field + end swatch. The swatches
          scrub LIVE (transient, one undo entry per scrub — the S5 pattern);
          the angle commits on Enter/blur (§2.1.7). */}
      {backgroundType === BACKGROUND_TYPE_GRADIENT &&
        gradientBackground !== null && (
          <div className="flex items-center gap-1.5">
            <input
              id={GRADIENT_FROM_INPUT_ID}
              type="color"
              aria-label={GRADIENT_FROM_ARIA}
              className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1"
              value={gradientBackground.from.slice(0, 7)}
              onChange={(e) => liveGradientStop("from", e.target.value)}
              onBlur={() => facade.commands.endGesture()}
            />
            <Input
              id={GRADIENT_ANGLE_INPUT_ID}
              type="number"
              aria-label={GRADIENT_ANGLE_LABEL}
              className="h-9 min-w-0 flex-1"
              value={angleDraft ?? String(gradientBackground.angle)}
              onChange={(e) => setAngleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  commitAngle()
                } else if (e.key === "Escape") {
                  setAngleDraft(null) // revert the draft
                }
              }}
              onBlur={commitAngle}
              spellCheck={false}
              autoComplete="off"
            />
            <input
              id={GRADIENT_TO_INPUT_ID}
              type="color"
              aria-label={GRADIENT_TO_ARIA}
              className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1"
              value={gradientBackground.to.slice(0, 7)}
              onChange={(e) => liveGradientStop("to", e.target.value)}
              onBlur={() => facade.commands.endGesture()}
            />
          </div>
        )}

      {/* Image kind: a re-pick button + the fit selector. The button reuses the
          always-mounted hidden file input; the fit is a discrete commit
          (preserving the chosen src). */}
      {backgroundType === BACKGROUND_TYPE_IMAGE && imageBackground !== null && (
        <div className="flex items-center gap-1.5">
          <Button
            id={IMAGE_BUTTON_ID}
            variant="outline"
            size="sm"
            className="h-9 min-w-0 flex-1"
            onClick={() => fileInputRef.current?.click()}
          >
            {IMAGE_CHANGE_LABEL}
          </Button>
          <Select value={imageBackground.fit} onValueChange={onFitChange}>
            <SelectTrigger
              id={IMAGE_FIT_SELECT_ID}
              aria-label={IMAGE_FIT_LABEL}
              className="h-9 w-28 shrink-0"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cover">{IMAGE_FIT_COVER_LABEL}</SelectItem>
              <SelectItem value="contain">
                {IMAGE_FIT_CONTAIN_LABEL}
              </SelectItem>
              <SelectItem value="stretch">{IMAGE_FIT_STRETCH_LABEL}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {/* The hidden file input for the image background — ALWAYS mounted
          (outside the conditional per-type controls) so the type Select can
          open it even when the current background is not yet an image. */}
      <input
        ref={fileInputRef}
        id={IMAGE_INPUT_ID}
        type="file"
        accept="image/*"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={onImageFile}
      />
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
