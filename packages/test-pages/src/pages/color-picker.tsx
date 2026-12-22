import type { ColorFormats } from "tinycolor2"
import { useState } from "react"

import { TranslationsProvider } from "@bluevoid/i18n"
import {
  AlphaSlider,
  ColorArea,
  ColorSwatches,
  HueSlider,
  InputColor,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

// The picker family speaks ratio HSV (0..1) — the shape the legacy
// EditableColor passed (the package smoke test uses pure red =
// { h: 0, s: 1, v: 1, a: 1 } and reads back R=255).
const RED: ColorFormats.HSVA = { h: 0, s: 1, v: 1, a: 1 }
const BLUE: ColorFormats.HSVA = { h: 0.6, s: 1, v: 1, a: 1 }

// colors.json lives inside the package (not exported), so the standalone
// swatches demo passes its own small palette — same { group: { name: hex } }
// shape; group keys starting with "_" render without a label.
const SWATCH_COLORS = {
  Brand: {
    blue: "#3b82f6",
    indigo: "#6366f1",
    violet: "#8b5cf6",
  },
  Status: {
    ok: "#22c55e",
    warn: "#eab308",
    fail: "#ef4444",
  },
}

export default function TestColorPicker() {
  const [color, setColor] = useState<ColorFormats.HSVA>(BLUE)
  const [areaColor, setAreaColor] = useState<ColorFormats.HSVA>(RED)
  const [swatchColor, setSwatchColor] = useState<string>("#3b82f6")

  return (
    // The component reads t.color_palette — self-contained provider so the
    // page also works outside an app that mounts one (nesting under the
    // apps/web root provider is harmless: same cookie-driven locale).
    <TranslationsProvider>
      <div className="flex flex-col gap-8">
        <TestSection title="InputColor — the full picker (area, hue/alpha sliders, RGBA + HSV readouts, palette)">
          <InputColor value={color} onChange={setColor} />
          <p className="text-xs text-muted-foreground">
            onChange → h {color.h.toFixed(2)} · s {color.s.toFixed(2)} · v{" "}
            {color.v.toFixed(2)} · a {(color.a ?? 1).toFixed(2)}
          </p>
        </TestSection>

        <TestSection title="Parts — ColorArea, HueSlider, AlphaSlider (ratio HSV state)">
          <div className="flex flex-wrap items-start gap-6">
            <ColorArea value={areaColor} onChange={setAreaColor} />
            <div className="flex w-52 flex-col gap-6">
              <HueSlider value={areaColor} onChange={setAreaColor} />
              <AlphaSlider value={areaColor} onChange={setAreaColor} />
              <div
                className="h-6 w-full rounded border"
                style={{
                  background: `hsla(${Math.round(areaColor.h * 360)}, 100%, 50%, ${areaColor.a ?? 1})`,
                }}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            h {areaColor.h.toFixed(2)} · s {areaColor.s.toFixed(2)} · v{" "}
            {areaColor.v.toFixed(2)} · a {(areaColor.a ?? 1).toFixed(2)} — the
            same state the useColor hook drives inside InputColor.
          </p>
        </TestSection>

        <TestSection title="ColorSwatches — click a swatch">
          <div className="flex items-start gap-4">
            <ColorSwatches
              colors={SWATCH_COLORS}
              onClick={setSwatchColor}
              className="w-fit"
            />
            <div className="flex flex-col items-center gap-1">
              <div
                className="h-6 w-6 rounded border"
                style={{ background: swatchColor }}
              />
              <span className="text-xs text-muted-foreground">
                {swatchColor}
              </span>
            </div>
          </div>
        </TestSection>
      </div>
    </TranslationsProvider>
  )
}