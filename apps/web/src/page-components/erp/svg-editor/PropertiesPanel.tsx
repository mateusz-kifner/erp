// PropertiesPanel.tsx — the properties panel (step 6.8, stage S8; design:
// docs/svg-editor-plan.md §5.2 "Properties panel" + the P2 rows §2.1.6
// (fill/stroke opacity) and §2.1.7 (numeric geometry fields)).
//
// Selection-aware (S7 handoff notes 1–3): mounts in the page's right column
// ABOVE the canvas-size section; reads the ONE `selection` slice through the
// bridge hook (module-level pure selectors returning snapshot references —
// no second selection state anywhere, §2 #29); every mutation goes through
// the command bus (`set-style` for paint, §2.1.6; `update-shape-geometry`
// for numeric fields, §2.1.7) — the panel owns no document state.
//
// Commit semantics (the plan's field-edit discipline, §2.1.7):
//   - discrete edits (hex Enter/blur, None, width slider keyboard, numeric
//     inputs) dispatch NON-transient — exactly one undo entry per commit;
//   - continuous picker drags (ColorArea/HueSlider/AlphaSlider) and the
//     stroke-width slider DRAG dispatch TRANSIENT (`{ transient: true }`) —
//     live canvas preview while dragging, ONE undo entry per gesture via the
//     bus's coalescing window (§2.1.3/§3.6), closed by endGesture on scrub
//     end / value commit / popover close.
//
// Recorded S8 judgments (operator asleep — best judgment, undoable; full
// list in the commit body):
//   - the kit's InputColor composite is NOT used — it imports @bluevoid/i18n
//     (operator decision §10 entry 17 bans i18n in the editor); the popover
//     composes the kit's existing ColorArea + HueSlider + AlphaSlider
//     (§2.1.6) directly, which are the plan's named components.
//   - kit HSVA convention: h/s/v/a are 0–1 RATIOS (EditableColor/InputColor
//     pattern — the kit thumbs position at `h * 360` / `s * 200`).
//   - `null` ("none") and unparseable colors start the picker from black;
//     alpha lives ONLY in the separate opacity field — never baked into the
//     hex (§2.1.6 adjudication).
//   - empty/invalid hex reverts silently ("none" is set only via the None
//     button — the CanvasSizeControls precedent); committed hex is
//     normalized through tinycolor2.toHexString().
//   - the stroke-width numeric input clamps to the slider range (0–24) —
//     one range authority for the row (§5.2 "Slider (0–24, step 1)").
//   - multi-selection (>1): the "{count} shapes selected" readout (§2.1.3)
//     + style controls that apply to ALL selected ids (`set-style` takes
//     `ids` — the bus's design); displayed values come from the FIRST
//     selected shape (mainstream apply-to-all semantics; recorded).
//   - the slider's endGesture fires from onValueCommit AND onKeyUp AND
//     onPointerUp — Radix 1.2.0's internal commit ordering is not a
//     contract; all three closers are idempotent no-ops when no window is
//     open (recorded robustness judgment).
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top of the file (§5.3 convention).
import { useMemo, useState, type ReactNode } from "react"
import tinycolor2, { type ColorFormats } from "tinycolor2"
import {
  shapeWorldBox,
  type EditorState,
  type EditorStoreFacade,
  type Shape,
  type ShapeGeometryPatch,
  type Style,
} from "@bluevoid/svg-editor"

import Button from "@/components/ui/Button"
import AlphaSlider from "@/components/ui/ColorPicker/AlphaSlider"
import ColorArea from "@/components/ui/ColorPicker/ColorArea"
import HueSlider from "@/components/ui/ColorPicker/HueSlider"
import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/Popover"
import { Slider } from "@/components/ui/Slider"

import { useSvgEditorStore } from "./useSvgEditorStore"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

const PROPERTIES_HEADING = "Properties"
const NO_SELECTION_HINT = "No selection"
const FILL_LABEL = "Fill"
const STROKE_LABEL = "Stroke"
const STROKE_WIDTH_LABEL = "Stroke width"
const NONE_LABEL = "None"
const FILL_COLOR_ARIA = "Fill color"
const STROKE_COLOR_ARIA = "Stroke color"
const FILL_NONE_ARIA = "Set fill to none"
const STROKE_NONE_ARIA = "Set stroke to none"

/** §2.1.6 — the opacity rows (hard-coded English per the adjudication). */
const FILL_OPACITY_LABEL = "Fill opacity"
const STROKE_OPACITY_LABEL = "Stroke opacity"

/** §2.1.7 — the numeric-geometry group labels + bbox readout. */
const POSITION_LABEL = "Position"
const SIZE_LABEL = "Size"
const BOUNDING_BOX_LABEL = "Bounding box"

/** §2.1.3: the multi-selection readout (only ever rendered with count > 1,
 *  so the plural is always correct — recorded). */
function shapesSelectedLabel(count: number): string {
  return `${count} shapes selected`
}

// ---------------------------------------------------------------------------
// Field constants
// ---------------------------------------------------------------------------

/** §5.2: "Stroke width: Slider (0–24, step 1) + numeric Input". */
const STROKE_WIDTH_MIN = 0
const STROKE_WIDTH_MAX = 24
const STROKE_WIDTH_STEP = 1

const FILL_HEX_INPUT_ID = "svg-editor-fill-hex"
const STROKE_HEX_INPUT_ID = "svg-editor-stroke-hex"
const STROKE_WIDTH_INPUT_ID = "svg-editor-stroke-width"
const FILL_OPACITY_INPUT_ID = "svg-editor-fill-opacity"
const STROKE_OPACITY_INPUT_ID = "svg-editor-stroke-opacity"

// ---------------------------------------------------------------------------
// §2.1.7 geometry-field constants
// ---------------------------------------------------------------------------

/** Coordinates clamp to ±100 000 (generous; the canvas-size 16–8192 bounds
 *  are about the canvas, not shape coordinates — recorded). */
const GEOMETRY_COORD_LIMIT = 100000
/** Sizes clamp to ≥ 0 (negative width/height is legal SVG but meaningless
 *  as user intent — recorded; no upper bound on sizes). */
const GEOMETRY_SIZE_MIN = 0

// ---------------------------------------------------------------------------
// Bridge selectors (module-level PURE; snapshot references — S5 contract)
// ---------------------------------------------------------------------------

const selectSelection = (s: EditorState): readonly string[] => s.selection
const selectShapes = (s: EditorState): readonly Shape[] => s.document.shapes

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1)
}

/** 3-decimal display formatting — the pipeline's only normalization (§4.1);
 *  String(-0) === "0" (Math.round kills the negative zero). */
function fmtNum(value: number): string {
  return String(Math.round(value * 1000) / 1000)
}

/**
 * Style color + opacity → the kit's HSVA convention (0–1 ratios). `null`
 * (SVG none) and unparseable colors (e.g. an imported "currentColor") start
 * the picker from black — picking a color replaces them; alpha rides the
 * SEPARATE opacity field (§2.1.6 — never baked into the hex).
 */
function toPickerHsva(
  color: string | null,
  opacity: number
): ColorFormats.HSVA {
  const parsed = color === null ? null : tinycolor2(color)
  if (parsed === null || !parsed.isValid()) {
    return { h: 0, s: 1, v: 0, a: clamp01(opacity) }
  }
  const hsv = parsed.toHsv()
  return { h: hsv.h / 360, s: hsv.s, v: hsv.v, a: clamp01(opacity) }
}

// ---------------------------------------------------------------------------
// ColorField — one paint row (fill or stroke): swatch popover + hex + none
// ---------------------------------------------------------------------------

interface ColorFieldProps {
  /** "Fill" | "Stroke" — the row label. */
  label: string
  /** Which Style field this row edits (fill vs stroke color AND opacity). */
  colorKey: "fill" | "stroke"
  /** The committed color (null = SVG none). */
  color: string | null
  /** §2.1.6 — the committed opacity (0–1), a SEPARATE Style field (never
   *  baked into the hex). */
  opacity: number
  /** Discrete commit (hex Enter/blur, None, opacity Enter/blur) — one undo
   *  entry. */
  onCommit: (patch: Partial<Style>) => void
  /** Live picker drag — transient coalescing (one undo entry per scrub). */
  onLive: (patch: Partial<Style>) => void
  /** Closes the panel's transient gesture window (scrub end / popover close). */
  onGestureEnd: () => void
  hexInputId: string
  opacityInputId: string
  triggerAriaLabel: string
  noneAriaLabel: string
}

function ColorField({
  label,
  colorKey,
  color,
  opacity,
  onCommit,
  onLive,
  onGestureEnd,
  hexInputId,
  opacityInputId,
  triggerAriaLabel,
  noneAriaLabel,
}: ColorFieldProps) {
  // Hex draft: null = not editing (the input shows the committed value);
  // a string = mid-typing — commit only on Enter/blur (§2.1.7 discipline;
  // per-keystroke would spam the undo stack).
  const [hexDraft, setHexDraft] = useState<string | null>(null)
  // Opacity-% draft — same Enter/blur discipline as the hex (the plan's
  // "numeric input commits like §2.1.7", §2.1.6).
  const [opacityDraft, setOpacityDraft] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)

  /** The patch key for this row's opacity (§2.1.6 — fillOpacity vs
   *  strokeOpacity; derived from colorKey, not a second prop). */
  const isFill = colorKey === "fill"

  const hsva = toPickerHsva(color, opacity)
  const pct = Math.round(opacity * 100)

  const commitHex = (): void => {
    if (hexDraft === null) return // not editing — blur without a change
    const trimmed = hexDraft.trim()
    const parsed = trimmed === "" ? null : tinycolor2(trimmed)
    if (parsed === null || !parsed.isValid()) {
      // Empty/invalid → revert silently; "none" is set ONLY via the None
      // button (the CanvasSizeControls precedent — recorded).
      setHexDraft(null)
      return
    }
    const hex = parsed.toHexString()
    onCommit(isFill ? { fill: hex } : { stroke: hex })
    setHexDraft(null)
  }

  /** §2.1.6 numeric row: clamp 0–100, INTEGER percent (step 5 recorded),
   *  stored back as a 0–1 ratio; Enter/blur commit, Escape/invalid revert. */
  const commitOpacity = (): void => {
    if (opacityDraft === null) return
    const trimmed = opacityDraft.trim()
    const parsed = trimmed === "" ? Number.NaN : Number(trimmed)
    if (!Number.isFinite(parsed)) {
      setOpacityDraft(null) // invalid/empty → revert silently
      return
    }
    const clampedPct = Math.round(clampNum(parsed, 0, 100))
    onCommit(
      isFill
        ? { fillOpacity: clampedPct / 100 }
        : { strokeOpacity: clampedPct / 100 }
    )
    setOpacityDraft(null)
  }

  /** One ColorArea/HueSlider drag step → transient set-style (live preview;
   *  the bus's coalescing window keeps it ONE undo entry per scrub, §2.1.3).
   *  HEX ONLY — the picker state's alpha channel is the committed opacity
   *  carried through untouched, so a color scrub can never touch it. */
  const pickFromPicker = (next: ColorFormats.HSVA): void => {
    const hex = tinycolor2.fromRatio(next).toHexString()
    onLive(isFill ? { fill: hex } : { stroke: hex })
  }

  /** One AlphaSlider drag step → transient opacity patch (§2.1.6: the kit
   *  part's x IS the alpha ratio; hex untouched — alpha never baked). */
  const pickAlpha = (next: ColorFormats.HSVA): void => {
    const a = clamp01(next.a)
    onLive(isFill ? { fillOpacity: a } : { strokeOpacity: a })
  }

  // Scrub end (mantine useMove flips `active`): close the transient window.
  // The requestAnimationFrame safety net covers the recorded stray-rAF
  // race — the last pointermove's rAF callback can dispatch AFTER this
  // close and re-open the window; rAF callbacks run in schedule order
  // (the stray was scheduled first), so a second close next frame
  // re-closes it. endGesture is a no-op when no window is open.
  const handlePartActive = (active: boolean): void => {
    if (active) return
    onGestureEnd()
    requestAnimationFrame(() => onGestureEnd())
  }

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={hexInputId} label={label} />
      <div className="flex items-center gap-1.5">
        <Popover
          open={pickerOpen}
          onOpenChange={(open) => {
            setPickerOpen(open)
            if (!open) onGestureEnd() // a scrub interrupted by a close
          }}
        >
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 shrink-0"
              aria-label={triggerAriaLabel}
            >
              <SwatchVisual color={color} />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-3">
            <div className="flex flex-col gap-3">
              <ColorArea
                value={hsva}
                onChange={pickFromPicker}
                onActive={handlePartActive}
              />
              <HueSlider
                value={hsva}
                onChange={pickFromPicker}
                onActive={handlePartActive}
              />
              <AlphaSlider
                value={hsva}
                onChange={pickAlpha}
                onActive={handlePartActive}
              />
            </div>
          </PopoverContent>
        </Popover>
        <Input
          id={hexInputId}
          type="text"
          className="h-9 min-w-0 flex-1 font-mono"
          value={hexDraft ?? color ?? ""}
          onChange={(e) => setHexDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commitHex()
            } else if (e.key === "Escape") {
              setHexDraft(null) // revert the draft to the committed value
            }
          }}
          onBlur={commitHex}
          spellCheck={false}
          autoComplete="off"
        />
        <Button
          variant="ghost"
          size="sm"
          className="h-9 shrink-0"
          aria-label={noneAriaLabel}
          onClick={() => onCommit(isFill ? { fill: null } : { stroke: null })}
        >
          {NONE_LABEL}
        </Button>
      </div>
      {/* §2.1.6 — the opacity row under each color row: integer percent,
          step 5, aria-label carrying the CURRENT value (the adjudicated
          string requirement). */}
      <div className="flex items-center gap-1.5">
        <Label
          htmlFor={opacityInputId}
          label={isFill ? FILL_OPACITY_LABEL : STROKE_OPACITY_LABEL}
        />
        <Input
          id={opacityInputId}
          type="number"
          min={0}
          max={100}
          step={5}
          className="h-9 w-20"
          aria-label={`${isFill ? FILL_OPACITY_LABEL : STROKE_OPACITY_LABEL} ${pct}%`}
          value={opacityDraft ?? String(pct)}
          onChange={(e) => setOpacityDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commitOpacity()
            } else if (e.key === "Escape") {
              setOpacityDraft(null)
            }
          }}
          onBlur={commitOpacity}
        />
        <span className="text-sm text-muted-foreground">%</span>
      </div>
    </div>
  )
}

/** The swatch inside the popover trigger: the committed color, or a slashed
 *  placeholder for "none" (recorded visual judgment). */
function SwatchVisual({ color }: { color: string | null }) {
  if (color === null) {
    return (
      <span
        className="block h-5 w-5 rounded-sm border bg-muted"
        style={{
          backgroundImage:
            "linear-gradient(45deg, transparent 44%, #ef4444 44%, #ef4444 56%, transparent 56%)",
        }}
      />
    )
  }
  return (
    <span
      className="block h-5 w-5 rounded-sm border"
      style={{ backgroundColor: color }}
    />
  )
}

// ---------------------------------------------------------------------------
// StrokeWidthField — slider (§5.2) + numeric input, one row
// ---------------------------------------------------------------------------

interface StrokeWidthFieldProps {
  width: number
  onCommit: (patch: Partial<Style>) => void
  onLive: (patch: Partial<Style>) => void
  onGestureEnd: () => void
}

function StrokeWidthField({
  width,
  onCommit,
  onLive,
  onGestureEnd,
}: StrokeWidthFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)

  const commitDraft = (): void => {
    if (draft === null) return
    const trimmed = draft.trim()
    const parsed = trimmed === "" ? Number.NaN : Number(trimmed)
    if (!Number.isFinite(parsed)) {
      setDraft(null) // invalid/empty → revert silently (§2.1.7 discipline)
      return
    }
    // Clamp to the slider range — one range authority for the row (recorded).
    const clamped = Math.min(
      Math.max(parsed, STROKE_WIDTH_MIN),
      STROKE_WIDTH_MAX
    )
    onCommit({ strokeWidth: clamped })
    setDraft(null) // the bridge re-renders the committed truth
  }

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={STROKE_WIDTH_INPUT_ID} label={STROKE_WIDTH_LABEL} />
      <div className="flex items-center gap-2">
        <Slider
          className="min-w-0 flex-1"
          min={STROKE_WIDTH_MIN}
          max={STROKE_WIDTH_MAX}
          step={STROKE_WIDTH_STEP}
          value={[clampNum(width, STROKE_WIDTH_MIN, STROKE_WIDTH_MAX)]}
          aria-label={STROKE_WIDTH_LABEL}
          onValueChange={(values) => {
            const next = values[0]
            if (next !== undefined) onLive({ strokeWidth: next })
          }}
          // Gesture-end closers — all idempotent (recorded robustness
          // judgment: Radix 1.2.0's onValueCommit ordering is internal).
          onValueCommit={() => onGestureEnd()}
          onKeyUp={() => onGestureEnd()}
          onPointerUp={() => onGestureEnd()}
        />
        <Input
          id={STROKE_WIDTH_INPUT_ID}
          type="number"
          min={STROKE_WIDTH_MIN}
          max={STROKE_WIDTH_MAX}
          step={STROKE_WIDTH_STEP}
          className="h-9 w-16 shrink-0"
          value={draft ?? fmtNum(width)}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              commitDraft()
            } else if (e.key === "Escape") {
              setDraft(null)
            }
          }}
          onBlur={commitDraft}
        />
      </div>
    </div>
  )
}

function clampNum(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

// ---------------------------------------------------------------------------
// GeometryFields — per-kind numeric inputs (§2.1.7) + the bbox readout
// ---------------------------------------------------------------------------

/** One numeric geometry input. The draft discipline is identical to the
 *  hex row (§2.1.7 adjudicated): commit on Enter/blur, NEVER per keystroke
 *  (per-keystroke would spam the undo stack with half-typed geometry);
 *  Escape reverts; invalid/empty reverts silently on blur. Clamping happens
 *  HERE (min/max props — coordinates ±100 000, sizes ≥ 0, recorded); the
 *  parent maps the clamped value onto the model (ellipse diameters ÷2 at
 *  the panel boundary, §2.1.7). */
interface GeometryFieldInputProps {
  id: string
  label: string
  /** Current DISPLAYED value — ellipse W/H show DIAMETERS (§2.1.7). */
  value: number
  min: number
  /** Omitted for sizes — no upper bound is recorded (§2.1.7). */
  max?: number
  onCommit: (value: number) => void
}

function GeometryFieldInput({
  id,
  label,
  value,
  min,
  max,
  onCommit,
}: GeometryFieldInputProps) {
  const [draft, setDraft] = useState<string | null>(null)

  const commitDraft = (): void => {
    if (draft === null) return
    const trimmed = draft.trim()
    const parsed = trimmed === "" ? Number.NaN : Number(trimmed)
    if (!Number.isFinite(parsed)) {
      setDraft(null) // invalid/empty → revert silently (§2.1.7)
      return
    }
    const clamped = Math.min(
      Math.max(parsed, min),
      max ?? Number.POSITIVE_INFINITY
    )
    onCommit(clamped)
    setDraft(null) // the bridge re-renders the committed truth
  }

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id} label={label} />
      <Input
        id={id}
        type="number"
        className="h-9"
        min={min}
        max={max}
        value={draft ?? fmtNum(value)}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commitDraft()
          } else if (e.key === "Escape") {
            setDraft(null)
          }
        }}
        onBlur={commitDraft}
      />
    </div>
  )
}

/** §2.1.7 group label ("Position" / "Size") + a 2-column field grid. */
function GeometryGroup({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="grid grid-cols-2 gap-2">{children}</div>
    </div>
  )
}

interface GeometryFieldsProps {
  /** The single selected shape (§2.1.7 — fields hidden when >1). */
  shape: Shape
  /** The editor instance — dispatches `update-shape-geometry` itself (the
   *  endGesture belt mirrors commitStyle: a stale transient window can
   *  never swallow a discrete commit). */
  facade: EditorStoreFacade
}

function GeometryFields({ shape, facade }: GeometryFieldsProps) {
  const commitGeometry = (patch: ShapeGeometryPatch): void => {
    facade.commands.endGesture()
    facade.commands.dispatch({
      type: "update-shape-geometry",
      id: shape.id,
      geometry: patch,
    })
  }

  const coordProps = {
    min: -GEOMETRY_COORD_LIMIT,
    max: GEOMETRY_COORD_LIMIT,
  }

  switch (shape.kind) {
    case "rect":
      return (
        <div className="flex flex-col gap-3">
          <GeometryGroup label={POSITION_LABEL}>
            <GeometryFieldInput
              id="svg-editor-geo-x"
              label="X"
              value={shape.x}
              {...coordProps}
              onCommit={(x) => commitGeometry({ x })}
            />
            <GeometryFieldInput
              id="svg-editor-geo-y"
              label="Y"
              value={shape.y}
              {...coordProps}
              onCommit={(y) => commitGeometry({ y })}
            />
          </GeometryGroup>
          <GeometryGroup label={SIZE_LABEL}>
            <GeometryFieldInput
              id="svg-editor-geo-w"
              label="W"
              value={shape.width}
              min={GEOMETRY_SIZE_MIN}
              onCommit={(width) => commitGeometry({ width })}
            />
            <GeometryFieldInput
              id="svg-editor-geo-h"
              label="H"
              value={shape.height}
              min={GEOMETRY_SIZE_MIN}
              onCommit={(height) => commitGeometry({ height })}
            />
          </GeometryGroup>
        </div>
      )
    case "ellipse":
      // X/Y = center (cx/cy); W/H display DIAMETERS and map to rx/ry at
      // this boundary (§2.1.7 — recorded).
      return (
        <div className="flex flex-col gap-3">
          <GeometryGroup label={POSITION_LABEL}>
            <GeometryFieldInput
              id="svg-editor-geo-x"
              label="X"
              value={shape.cx}
              {...coordProps}
              onCommit={(cx) => commitGeometry({ cx })}
            />
            <GeometryFieldInput
              id="svg-editor-geo-y"
              label="Y"
              value={shape.cy}
              {...coordProps}
              onCommit={(cy) => commitGeometry({ cy })}
            />
          </GeometryGroup>
          <GeometryGroup label={SIZE_LABEL}>
            <GeometryFieldInput
              id="svg-editor-geo-w"
              label="W"
              value={shape.rx * 2}
              min={GEOMETRY_SIZE_MIN}
              onCommit={(diameter) => commitGeometry({ rx: diameter / 2 })}
            />
            <GeometryFieldInput
              id="svg-editor-geo-h"
              label="H"
              value={shape.ry * 2}
              min={GEOMETRY_SIZE_MIN}
              onCommit={(diameter) => commitGeometry({ ry: diameter / 2 })}
            />
          </GeometryGroup>
        </div>
      )
    case "line":
      // A single 2×2 grid with NO group headings — the plan's "Position"/
      // "Size" labels frame rect/ellipse boxes; a line's four endpoints
      // are neither (recorded judgment).
      return (
        <div className="grid grid-cols-2 gap-2">
          <GeometryFieldInput
            id="svg-editor-geo-x1"
            label="X1"
            value={shape.x1}
            {...coordProps}
            onCommit={(x1) => commitGeometry({ x1 })}
          />
          <GeometryFieldInput
            id="svg-editor-geo-y1"
            label="Y1"
            value={shape.y1}
            {...coordProps}
            onCommit={(y1) => commitGeometry({ y1 })}
          />
          <GeometryFieldInput
            id="svg-editor-geo-x2"
            label="X2"
            value={shape.x2}
            {...coordProps}
            onCommit={(x2) => commitGeometry({ x2 })}
          />
          <GeometryFieldInput
            id="svg-editor-geo-y2"
            label="Y2"
            value={shape.y2}
            {...coordProps}
            onCommit={(y2) => commitGeometry({ y2 })}
          />
        </div>
      )
    default: {
      // path/polyline/polygon: bbox READOUT only — no meaningful per-kind
      // inputs exist until the deferred vertex editor (§2.1.7/#2.1.8,
      // recorded). shapeWorldBox handles all kinds via the local-box seam.
      const box = shapeWorldBox(shape)
      return (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground">
            {BOUNDING_BOX_LABEL}
          </span>
          <p className="font-mono text-xs text-stone-950 dark:text-stone-200">
            X {fmtNum(box.x)} · Y {fmtNum(box.y)} · W {fmtNum(box.width)} · H{" "}
            {fmtNum(box.height)}
          </p>
        </div>
      )
    }
  }
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------

export interface PropertiesPanelProps {
  /** The editor instance — created by the PAGE OWNER (§3.4 rule 1; S7
   *  handoff note 2 — the panel never creates a store). */
  facade: EditorStoreFacade
}

export function PropertiesPanel({ facade }: PropertiesPanelProps) {
  const selection = useSvgEditorStore(facade.store, selectSelection)
  const shapes = useSvgEditorStore(facade.store, selectShapes)

  // Selected shapes in selection order. The bridge's object-selector
  // pattern (§3.4 rule 2): useMemo over two snapshot references — stable
  // until one of them changes; no phantom renders on unrelated commits.
  const selected = useMemo(() => {
    const byId = new Map(shapes.map((s) => [s.id, s]))
    return selection
      .map((id) => byId.get(id))
      .filter((s): s is Shape => s !== undefined)
  }, [shapes, selection])

  // The displayed style for single AND multi selection (first selected
  // shape — mainstream apply-to-all semantics, recorded above).
  const first = selected[0]

  /** Discrete style commit — closes any stale transient window FIRST (belt;
   *  endGesture is a no-op when none is open), then ONE undo entry. */
  const commitStyle = (patch: Partial<Style>): void => {
    facade.commands.endGesture()
    facade.commands.dispatch({ type: "set-style", ids: selection, patch })
  }

  /** Live drag — transient coalescing: live canvas preview, ONE undo entry
   *  per gesture (§2.1.3/§3.6). */
  const liveStyle = (patch: Partial<Style>): void => {
    facade.commands.dispatch(
      { type: "set-style", ids: selection, patch },
      { transient: true }
    )
  }

  const endGesture = (): void => {
    facade.commands.endGesture()
  }

  return (
    <section className="flex flex-col gap-3" aria-label={PROPERTIES_HEADING}>
      <h2 className="text-sm font-medium text-stone-950 dark:text-stone-200">
        {PROPERTIES_HEADING}
      </h2>

      {first === undefined ? (
        <p className="text-sm text-muted-foreground">{NO_SELECTION_HINT}</p>
      ) : (
        <>
          {selected.length > 1 && (
            <p className="text-sm text-muted-foreground">
              {shapesSelectedLabel(selected.length)}
            </p>
          )}

          <ColorField
            label={FILL_LABEL}
            colorKey="fill"
            color={first.style.fill}
            opacity={first.style.fillOpacity}
            onCommit={commitStyle}
            onLive={liveStyle}
            onGestureEnd={endGesture}
            hexInputId={FILL_HEX_INPUT_ID}
            opacityInputId={FILL_OPACITY_INPUT_ID}
            triggerAriaLabel={FILL_COLOR_ARIA}
            noneAriaLabel={FILL_NONE_ARIA}
          />
          <ColorField
            label={STROKE_LABEL}
            colorKey="stroke"
            color={first.style.stroke}
            opacity={first.style.strokeOpacity}
            onCommit={commitStyle}
            onLive={liveStyle}
            onGestureEnd={endGesture}
            hexInputId={STROKE_HEX_INPUT_ID}
            opacityInputId={STROKE_OPACITY_INPUT_ID}
            triggerAriaLabel={STROKE_COLOR_ARIA}
            noneAriaLabel={STROKE_NONE_ARIA}
          />
          <StrokeWidthField
            width={first.style.strokeWidth}
            onCommit={commitStyle}
            onLive={liveStyle}
            onGestureEnd={endGesture}
          />
          {/* §2.1.7 — numeric geometry fields: EXACTLY one selected shape
              (hidden for multi-selection — the readout above carries the
              count instead, recorded). */}
          {selected.length === 1 && (
            <GeometryFields shape={first} facade={facade} />
          )}
        </>
      )}
    </section>
  )
}
