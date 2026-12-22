import { useState } from "react"

import { Label, RadioGroup, RadioGroupItem } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestRadioGroup() {
  const [shipping, setShipping] = useState("standard")

  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <TestSection title="Controlled — pick a shipping speed">
        <RadioGroup value={shipping} onValueChange={setShipping}>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="standard" id="ship-standard" />
            <Label htmlFor="ship-standard">Standard (5–7 days)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="express" id="ship-express" />
            <Label htmlFor="ship-express">Express (2–3 days)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="overnight" id="ship-overnight" />
            <Label htmlFor="ship-overnight">Overnight</Label>
          </div>
        </RadioGroup>
        <p className="text-xs text-muted-foreground">
          value → {shipping === "" ? "none" : shipping}
        </p>
      </TestSection>

      <TestSection title="Disabled">
        <RadioGroup defaultValue="b">
          <div className="flex items-center gap-2">
            <RadioGroupItem value="a" id="radio-disabled-a" />
            <Label htmlFor="radio-disabled-a">Enabled</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="b" id="radio-disabled-b" disabled />
            <Label htmlFor="radio-disabled-b" className="text-muted-foreground">
              Disabled
            </Label>
          </div>
        </RadioGroup>
      </TestSection>
    </div>
  )
}