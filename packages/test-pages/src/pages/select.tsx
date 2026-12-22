import { useState } from "react"

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestSelect() {
  const [timezone, setTimezone] = useState<string | undefined>()

  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <TestSection title="Grouped options — controlled value">
        <Select value={timezone} onValueChange={setTimezone}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Select a timezone" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectLabel>Europe</SelectLabel>
              <SelectItem value="europe/warsaw">Warsaw</SelectItem>
              <SelectItem value="europe/london">London</SelectItem>
              <SelectItem value="europe/berlin">Berlin</SelectItem>
            </SelectGroup>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>Americas</SelectLabel>
              <SelectItem value="america/new_york">New York</SelectItem>
              <SelectItem value="america/sao_paulo">São Paulo</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">
          value → {timezone ?? "none"}
        </p>
      </TestSection>

      <TestSection title="Disabled">
        <Select disabled>
          <SelectTrigger className="w-full">
            <SelectValue placeholder="Disabled" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">Option A</SelectItem>
          </SelectContent>
        </Select>
      </TestSection>
    </div>
  )
}