import { useState } from "react"

import { Checkbox, Label } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestCheckbox() {
  const [accepted, setAccepted] = useState<boolean[]>([])
  const [indeterminate, setIndeterminate] = useState(true)

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Controlled — tracks every box">
        <div className="flex flex-col gap-3">
          {["Terms", "Privacy", "Marketing"].map((label, index) => (
            <div key={label} className="flex items-center gap-2">
              <Checkbox
                id={`cb-${index}`}
                checked={accepted[index] === true}
                onCheckedChange={(checked) =>
                  setAccepted((prev) => {
                    const next = [...prev]
                    next[index] = checked === true
                    return next
                  })
                }
              />
              <Label htmlFor={`cb-${index}`}>{label}</Label>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          checked → [{accepted.map((value) => String(value)).join(", ")}]
        </p>
      </TestSection>

      <TestSection title="Indeterminate + disabled">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Checkbox
              id="cb-indeterminate"
              checked={indeterminate ? "indeterminate" : true}
              onCheckedChange={(checked) => setIndeterminate(checked === "indeterminate")}
            />
            <Label htmlFor="cb-indeterminate">
              Toggles indeterminate → checked
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="cb-disabled" disabled />
            <Label htmlFor="cb-disabled" className="text-muted-foreground">
              Disabled (unchecked)
            </Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id="cb-disabled-checked" checked disabled />
            <Label htmlFor="cb-disabled-checked" className="text-muted-foreground">
              Disabled (checked)
            </Label>
          </div>
        </div>
      </TestSection>
    </div>
  )
}