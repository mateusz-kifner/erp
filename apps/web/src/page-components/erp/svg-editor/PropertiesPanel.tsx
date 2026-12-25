// PropertiesPanel.tsx — the properties panel (step 6.8, stage S8; design:
// docs/svg-editor-plan.md §5.2 "Properties panel" + the P2 rows §2.1.6
// (fill/stroke opacity) and §2.1.7 (numeric geometry fields)).
//
// Selection-aware (S7 handoff notes 1–3): mounts in the page's right column;
// reads the ONE `selection` slice through the bridge hook (module-level pure
// selectors returning snapshot references — no second selection state
// anywhere, §2 #29); every mutation goes through the command bus (`set-style`
// for paint, §2.1.6; `update-shape-geometry` for numeric fields, §2.1.7) —
// the panel owns no document state.
//
// TODO 6.14c — grouped, selection-aware sidebar (recorded judgments, best
// judgment, undoable; full list in the commit body):
//   - The panel is ONE grouped section stack: "Fill & stroke" (paint —
//     universal, ShapeBase carries style for every kind), "Geometry" and
//     "Transform" (single selection only — the S8/6.14b gates stay).
//   - Per-kind applicability comes from the feature core's
//     SHAPE_GEOMETRY_CAPABILITIES map (Model the Domain — one source of
//     truth, total over ShapeKind; 6.14d reuses it), not scattered
//     conditionals.
//   - NOTHING selected → the panel delegates to CanvasSizeControls AS-IS
//     (S5's background paint + checkerboard + size, its own store
//     subscriptions and commands — zero duplicated state). This retires the
//     §5.2 "CANVAS (always)" placement: canvas settings now appear only
//     when no shape is selected (the 6.14c item's literal spec).
//   - MULTI-selection shows the applicable COMMON subset — the paint group
//     (every kind shares Style) + the count readout. Per-kind groups were
//     rejected: geometry inputs are per-shape by definition (a mixed set has
//     no common field set until the vertex editor), and the paint group
//     already applies to all. Geometry/Transform stay single-selection.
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
// Recorded 6.13/6.14e judgments (TODO 2026-12-25 — picker revision, operator
// asleep; best judgment, undoable):
//   - 6.14e ROOT CAUSE + FIX: the picker state used to be re-derived from the
//     committed hex on EVERY render (`toPickerHsva` in ColorField). Hex
//     cannot carry hue when saturation is 0, and the default style's fill IS
//     black — so every hue-drag step committed #000000, re-derived h=0, and
//     the thumb snapped back: the slider was dead on any achromatic fill
//     (the first thing a user meets). The popover body now holds INTERNAL
//     HSVA state (the kit's own InputColor/useColor pattern — the reason the
//     legacy picker never had this bug), re-initialized on every open
//     (Radix unmounts PopoverContent when closed). A hue scrub on an
//     achromatic color therefore moves the thumb and keeps the hue until
//     saturation/value make it visible — standard HSV-picker semantics.
//   - a drag step that would not change the committed value dispatches
//     NOTHING (no empty undo entry from an achromatic hue scrub).
//   - 6.13 capability parity with the legacy kit picker: the popover gained
//     the kit's live preview strip (checkerboard + hex), the EYEDROPPER
//     button (mantine useEyeDropper, same as InputColor), and the swatch
//     PALETTE (the kit's ColorSwatches + colors.json — i18n-free, so the
//     §10-entry-17 ban does not reach it; the toggle label is hard-coded
//     English "Palette", the editor's string convention). Palette/eyedropper
//     picks are DISCRETE commits (one undo entry each, like None/hex-Enter).
//   - the kit's RGB/HSV numeric text columns are deliberately NOT ported:
//     the row's hex input already covers exact entry, and 8 more numeric
//     fields would re-create the InputColor layout the editor intentionally
//     does not embed (recorded — trivially additive later if wanted).
//   - the drag surfaces stay mouse-only (kit limitation, same as legacy);
//     the keyboard paths are the hex/opacity inputs + undo. Kit components
//     themselves are NOT touched — they are correct in their InputColor
//     context and shared with legacy src/ + packages/ui.
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top of the file (§5.3 convention).
import { useCallback, useMemo, useRef, useState, type ReactNode } from "react"
import { useEyeDropper } from "@mantine/hooks"
import { IconColorPicker } from "@tabler/icons-react"
import tinycolor2, { type ColorFormats } from "tinycolor2"
import {
  matrixRotationDeg,
  SHAPE_GEOMETRY_CAPABILITIES,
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
import ColorSwatches from "@/components/ui/ColorPicker/ColorSwatches"
import colors from "@/components/ui/ColorPicker/colors.json"
import HueSlider from "@/components/ui/ColorPicker/HueSlider"
import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/Popover"
import { Slider } from "@/components/ui/Slider"

import { CanvasSizeControls } from "./CanvasSizeControls"
import { useSvgEditorStore } from "./useSvgEditorStore"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

const PROPERTIES_HEADING = "Properties"
const FILL_LABEL = "Fill"
const STROKE_LABEL = "Stroke"
const STROKE_WIDTH_LABEL = "Stroke width"
const NONE_LABEL = "None"
const FILL_COLOR_ARIA = "Fill color"
const STROKE_COLOR_ARIA = "Stroke color"
const FILL_NONE_ARIA = "Set fill to none"
const STROKE_NONE_ARIA = "Set stroke to none"
/** 6.13 parity — the eyedropper + palette controls (hard-coded English,
 *  the editor's string convention; the legacy kit labels came from i18n). */
const EYEDROPPER_ARIA = "Pick color from screen"
const PALETTE_LABEL = "Palette"

/** §2.1.6 — the opacity rows (hard-coded English per the adjudication). */
const FILL_OPACITY_LABEL = "Fill opacity"
const STROKE_OPACITY_LABEL = "Stroke opacity"

/** §2.1.7 — the numeric-geometry group labels + bbox readout. */
const POSITION_LABEL = "Position"
const SIZE_LABEL = "Size"
const BOUNDING_BOX_LABEL = "Bounding box"

/** TODO 6.14c — the panel's group headings (hard-coded English, §5.3).
 *  Paint is universal; Geometry/Transform render for single selection only. */
const PAINT_GROUP_LABEL = "Fill & stroke"
const GEOMETRY_GROUP_LABEL = "Geometry"
const TRANSFORM_GROUP_LABEL = "Transform"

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

/** TODO 6.14b — the rotation row (single selection): a LIVE angle readout
 *  (the bridge re-renders on every commit, transient gesture steps
 *  included) + the reset button. Reset is the undoable `reset-rotation`
 *  command (one entry per click). Integer-degree display — a readout, not
 *  an input; the matrix keeps full precision (recorded). */
const ROTATION_LABEL = "Rotation"
const RESET_ROTATION_LABEL = "Reset"
const RESET_ROTATION_ARIA = "Reset rotation"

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
            <ColorPickerPopover
              color={color}
              opacity={opacity}
              isFill={isFill}
              onCommit={onCommit}
              onLive={onLive}
              onGestureEnd={onGestureEnd}
            />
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

// ---------------------------------------------------------------------------
// ColorPickerPopover — the fill/stroke picker body (6.13 revision)
// ---------------------------------------------------------------------------

interface ColorPickerPopoverProps {
  /** The committed color (null = SVG none). */
  color: string | null
  /** The committed opacity (0–1) — the picker's alpha channel's source. */
  opacity: number
  /** Which Style field this picker edits (fill vs stroke). */
  isFill: boolean
  /** Discrete commit (palette swatch, eyedropper) — one undo entry. */
  onCommit: (patch: Partial<Style>) => void
  /** Live picker drag — transient coalescing (one undo entry per scrub). */
  onLive: (patch: Partial<Style>) => void
  /** Closes the panel's transient gesture window (scrub end). */
  onGestureEnd: () => void
}

/** The popover body: kit ColorArea + HueSlider + AlphaSlider over the kit's
 *  internal-state pattern, plus the 6.13 parity additions (live preview
 *  strip, eyedropper, swatch palette).
 *
 *  6.14e: the HSVA state is INTERNAL — re-derived from the props only at
 *  mount (Radix unmounts PopoverContent on close, so every open starts from
 *  the committed truth). Deriving it per render instead made the hue slider
 *  dead on achromatic fills: hex carries no hue at s=0, so the drag's
 *  commit collapsed back to h=0 and the thumb snapped to the track start.
 *
 *  The drag handlers below are STABLE and read state through refs — see the
 *  comment at the refs for why (mantine useMove leaks its first-mount
 *  mousedown listener under React 19 StrictMode; the kit parts' callbacks
 *  can therefore fire from a mount-frozen closure). */
function ColorPickerPopover({
  color,
  opacity,
  isFill,
  onCommit,
  onLive,
  onGestureEnd,
}: ColorPickerPopoverProps) {
  const [hsva, setHsva] = useState<ColorFormats.HSVA>(() =>
    toPickerHsva(color, opacity)
  )
  const [paletteOpen, setPaletteOpen] = useState(false)
  const { supported, open: openEyeDropper } = useEyeDropper()

  // The kit parts' drag callbacks may fire from a MOUNT-FROZEN closure:
  // mantine's useMove binds its mousedown listener in an effect whose cleanup
  // skips removeEventListener while `ref.current` is null — and React 19's
  // StrictMode remount simulation runs exactly that cleanup with the ref
  // detached, leaking the first listener onto the element for the part's
  // whole life (verified in-browser via DOM-level listener tracing: the
  // leaked mount-time listener is the one that fires, so the part's `value`
  // prop inside its callback is stale across gestures). The handlers below
  // are therefore STABLE — the parts' useMove effect never re-registers, and
  // leaked or not, every firing listener calls the same function — reading
  // all mutable inputs through refs assigned during render. Each part handler
  // trusts ONLY the fields its part derives from the pointer (ColorArea:
  // s/v, HueSlider: h, AlphaSlider: a); everything else comes from the
  // picker's latest state.
  const hsvaRef = useRef(hsva)
  hsvaRef.current = hsva
  const latestRef = useRef({ color, opacity, isFill, onLive, onGestureEnd })
  latestRef.current = { color, opacity, isFill, onLive, onGestureEnd }

  /** One ColorArea/HueSlider drag step → internal state + transient set-style
   *  (live canvas preview; the bus's coalescing window keeps it ONE undo
   *  entry per scrub, §2.1.3). HEX ONLY — alpha rides the separate opacity
   *  field, never baked (a color scrub can never touch it). A step whose hex
   *  equals the committed color dispatches NOTHING — an achromatic hue scrub
   *  moves the thumb without spewing empty undo entries. */
  const pickColor = useCallback((next: ColorFormats.HSVA): void => {
    const { color: committed, isFill: fill, onLive: live } = latestRef.current
    setHsva(next)
    const hex = tinycolor2.fromRatio(next).toHexString()
    if (hex === committed) return
    live(fill ? { fill: hex } : { stroke: hex })
  }, [])

  /** One AlphaSlider drag step → transient opacity patch (§2.1.6: the kit
   *  part's x IS the alpha ratio; hex untouched — alpha never baked). */
  const pickAlpha = useCallback((next: ColorFormats.HSVA): void => {
    const { opacity: current, isFill: fill, onLive: live } = latestRef.current
    setHsva(next)
    const a = clamp01(next.a)
    if (a === current) return
    live(fill ? { fillOpacity: a } : { strokeOpacity: a })
  }, [])

  /** Per part: only the pointer-derived fields are trusted from `next`; the
   *  rest rides the picker's latest state (see the refs comment above). */
  const handleAreaChange = useCallback(
    (next: ColorFormats.HSVA): void => {
      pickColor({ ...hsvaRef.current, s: next.s, v: next.v })
    },
    [pickColor]
  )
  const handleHueChange = useCallback(
    (next: ColorFormats.HSVA): void => {
      pickColor({ ...hsvaRef.current, h: next.h })
    },
    [pickColor]
  )
  const handleAlphaChange = useCallback(
    (next: ColorFormats.HSVA): void => {
      pickAlpha({ ...hsvaRef.current, a: next.a })
    },
    [pickAlpha]
  )

  /** A palette swatch or an eyedropper pick: a DISCRETE action — one undo
   *  entry (the None/hex-Enter semantics), not a gesture scrub. */
  const pickHex = (hex: string): void => {
    const parsed = tinycolor2(hex)
    if (!parsed.isValid()) return
    const hsv = parsed.toHsv()
    setHsva({ h: hsv.h / 360, s: hsv.s, v: hsv.v, a: clamp01(opacity) })
    setPaletteOpen(false)
    onCommit(isFill ? { fill: parsed.toHexString() } : { stroke: parsed.toHexString() })
  }

  const pickFromEyeDropper = async (): Promise<void> => {
    try {
      const result = await openEyeDropper()
      if (result?.sRGBHex !== undefined) pickHex(result.sRGBHex)
    } catch {
      // The EyeDropper API rejects when the user cancels (Escape) — nothing
      // to do (the InputColor kit swallows the same rejection).
    }
  }

  // Scrub end (mantine useMove flips `active`): close the transient window.
  // The requestAnimationFrame safety net covers the recorded stray-rAF
  // race — the last pointermove's rAF callback can dispatch AFTER this
  // close and re-open the window; rAF callbacks run in schedule order
  // (the stray was scheduled first), so a second close next frame
  // re-closes it. endGesture is a no-op when no window is open.
  const handlePartActive = useCallback((active: boolean): void => {
    if (active) return
    latestRef.current.onGestureEnd()
    requestAnimationFrame(() => latestRef.current.onGestureEnd())
  }, [])

  const previewColor = tinycolor2.fromRatio(hsva)

  return (
    <div className="flex w-[360px] flex-col gap-3">
      {/* 6.13 parity — the kit's live preview strip (checkerboard so alpha
          reads) + hex readout + eyedropper (InputColor's pattern). */}
      <div className="flex items-center gap-2">
        <div
          className="h-8 flex-1 overflow-hidden rounded"
          style={{
            background:
              'url("/assets/checkerboard.svg") 0px 0px/16px 16px repeat',
          }}
        >
          <div
            className="h-full w-full"
            style={{ background: previewColor.toRgbString() }}
          />
        </div>
        <span className="font-mono text-xs text-stone-950 dark:text-stone-200">
          {previewColor.toHexString()}
        </span>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-8 w-8 shrink-0"
          aria-label={EYEDROPPER_ARIA}
          disabled={!supported}
          onClick={() => {
            void pickFromEyeDropper()
          }}
        >
          <IconColorPicker />
        </Button>
      </div>
      <ColorArea value={hsva} onChange={handleAreaChange} onActive={handlePartActive} />
      <HueSlider value={hsva} onChange={handleHueChange} onActive={handlePartActive} />
      <AlphaSlider value={hsva} onChange={handleAlphaChange} onActive={handlePartActive} />
      {/* 6.13 parity — the kit's swatch palette (colors.json; ColorSwatches
          is i18n-free, so the §10-entry-17 ban does not reach it). */}
      <Button
        type="button"
        variant="outline"
        className="w-full"
        aria-expanded={paletteOpen}
        onClick={() => setPaletteOpen((open) => !open)}
      >
        {PALETTE_LABEL}
      </Button>
      {paletteOpen && (
        <ColorSwatches colors={colors} onClick={pickHex} className="max-h-56" />
      )}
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

/** TODO 6.14c — one grouped section of the panel: a heading + stacked
 *  fields (the GeometryGroup's sibling — that one grids its children into
 *  the §2.1.7 Position/Size pairs, this one stacks whole field rows).
 *
 *  `children` is typed via the GLOBAL React namespace on purpose: the root
 *  `tsc --noEmit` (legacy:typecheck) resolves the imported `ReactNode` and
 *  the JSX children slot to DIFFERENT @types/react copies, so an imported
 *  ReactNode prop trips a pre-existing TS2322 debt (17 instances repo-wide;
 *  GeometryGroup above is one). Matching the slot's namespace keeps this
 *  component from ADDING to that debt. */
function PanelGroup({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <div className="flex flex-col gap-3">{children}</div>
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

  // TODO 6.14c — applicability comes from the feature core's capability map
  // (Model the Domain — ONE source of truth, total over ShapeKind; 6.14d
  // reuses it). "readonly" kinds (path/polyline/polygon — `d`/`points` have
  // no v1 field inputs until the deferred vertex editor, §2.1.7/#2.1.8)
  // render the bbox readout; "inputs" kinds render the typed fields below.
  if (SHAPE_GEOMETRY_CAPABILITIES[shape.kind] === "readonly") {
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
    case "path":
    case "polyline":
    case "polygon":
      // Unreachable: SHAPE_GEOMETRY_CAPABILITIES classifies these three
      // "readonly" and the gate above already routed them to the readout —
      // the Record is total, so no kind can land here.
      return null
  }
}

// ---------------------------------------------------------------------------
// RotationRow — the rotation readout + reset (TODO 6.14b)
// ---------------------------------------------------------------------------

/** The shape's CURRENT rotation (live readout) + the reset button. Reset
 *  dispatches the undoable `reset-rotation` — the endGesture belt mirrors
 *  commitGeometry (a stale transient window can never swallow a discrete
 *  commit). Single selection only — the geometry area's gate (§2.1.7);
 *  multi-selection reset stays reachable through the command (recorded). */
function RotationRow({
  shape,
  facade,
}: {
  shape: Shape
  facade: EditorStoreFacade
}) {
  const angleDeg = matrixRotationDeg(shape.transform)
  return (
    <div className="flex items-center gap-1.5">
      <Label label={ROTATION_LABEL} />
      <span className="font-mono text-sm text-stone-950 tabular-nums dark:text-stone-200">
        {`${Math.round(angleDeg)}°`}
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="h-9 shrink-0"
        aria-label={RESET_ROTATION_ARIA}
        onClick={() => {
          facade.commands.endGesture()
          facade.commands.dispatch({
            type: "reset-rotation",
            ids: [shape.id],
          })
        }}
      >
        {RESET_ROTATION_LABEL}
      </Button>
    </div>
  )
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

  // TODO 6.14c — NOTHING selected → canvas settings. The S5 section is
  // reused AS-IS (background paint + checkerboard + size — its own store
  // subscriptions and commands; zero duplicated state, §5.2's "CANVAS
  // (always)" placement retired by 6.14c). The hooks above run unconditionally;
  // this early return sits after them.
  const first = selected[0]
  if (first === undefined) {
    return <CanvasSizeControls facade={facade} />
  }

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

  // Single selection → the per-kind Geometry + Transform groups render too
  // (§2.1.7 / 6.14b gates); multi-selection keeps the applicable COMMON
  // subset — paint (every kind shares Style) — with the count readout above.
  const isSingle = selected.length === 1

  return (
    <section className="flex flex-col gap-3" aria-label={PROPERTIES_HEADING}>
      <h2 className="text-sm font-medium text-stone-950 dark:text-stone-200">
        {PROPERTIES_HEADING}
      </h2>

      {!isSingle && (
        <p className="text-sm text-muted-foreground">
          {shapesSelectedLabel(selected.length)}
        </p>
      )}

      {/* Paint — universal (ShapeBase carries style for every kind). The
          displayed values come from the FIRST selected shape (mainstream
          apply-to-all semantics, recorded above); `set-style` takes ALL ids. */}
      <PanelGroup label={PAINT_GROUP_LABEL}>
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
      </PanelGroup>

      {/* §2.1.7 — numeric geometry fields + TODO 6.14b rotation row: EXACTLY
          one selected shape (hidden for multi-selection — the readout above
          carries the count instead, recorded). Per-kind fields come from
          SHAPE_GEOMETRY_CAPABILITIES (GeometryFields). */}
      {isSingle && (
        <>
          <PanelGroup label={GEOMETRY_GROUP_LABEL}>
            <GeometryFields shape={first} facade={facade} />
          </PanelGroup>
          <PanelGroup label={TRANSFORM_GROUP_LABEL}>
            <RotationRow shape={first} facade={facade} />
          </PanelGroup>
        </>
      )}
    </section>
  )
}
