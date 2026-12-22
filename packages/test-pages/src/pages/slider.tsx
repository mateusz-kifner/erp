import { useState } from "react"

import { Label, Slider } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestSlider() {
  const [single, setSingle] = useState<number[]>([50])
  const [range, setRange] = useState<number[]>([25, 75])

  return (
    <div className="flex w-full max-w-md flex-col gap-8">
      <TestSection title="Single — drag or use arrow keys">
        <div className="flex flex-col gap-2">
          <Slider
            value={single}
            onValueChange={setSingle}
            max={100}
            step={1}
          />
          <p className="text-xs text-muted-foreground">
            value → {single[0]}
          </p>
        </div>
      </TestSection>

      <TestSection title="Range — two thumbs">
        <div className="flex flex-col gap-2">
          <Slider
            value={range}
            onValueChange={setRange}
            max={100}
            step={1}
            minStepsBetweenThumbs={5}
          />
          <p className="text-xs text-muted-foreground">
            value → [{range.map((value) => String(value)).join(", ")}]
          </p>
        </div>
      </TestSection>

      <TestSection title="With label + disabled">
        <div className="flex flex-col gap-3">
          <Label>Volume (disabled)</Label>
          <Slider defaultValue={[70]} max={100} step={10} disabled />
        </div>
      </TestSection>
    </div>
  )
}