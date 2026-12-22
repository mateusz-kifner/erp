import { useState } from "react"

import { Input, Label } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestInput() {
  const [value, setValue] = useState("")

  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <TestSection title="Controlled — type below">
        <Input
          placeholder="Type something…"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          value → {value === "" ? "empty" : value} ({value.length} chars)
        </p>
      </TestSection>

      <TestSection title="Disabled">
        <Input disabled placeholder="Disabled" />
      </TestSection>

      <TestSection title="Email + file">
        <div className="flex flex-col gap-2">
          <Label htmlFor="input-email">Email</Label>
          <Input id="input-email" type="email" placeholder="me@bluevoid.example" />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="input-file">Photo</Label>
          <Input id="input-file" type="file" className="cursor-pointer" />
        </div>
      </TestSection>
    </div>
  )
}