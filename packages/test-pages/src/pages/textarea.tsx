import { useState } from "react"

import { Label, Textarea } from "@bluevoid/ui"

import { TestSection } from "../layout"

const MAX = 120

export default function TestTextarea() {
  const [value, setValue] = useState("")

  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <TestSection title="Controlled — character counter">
        <div className="flex flex-col gap-2">
          <Label htmlFor="textarea-note">Note</Label>
          <Textarea
            id="textarea-note"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Type up to 120 characters…"
            maxLength={MAX}
          />
          <p className="text-xs text-muted-foreground">
            {value.length} / {MAX}
          </p>
        </div>
      </TestSection>

      <TestSection title="Disabled">
        <Textarea disabled placeholder="Disabled" />
      </TestSection>
    </div>
  )
}