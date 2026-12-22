import { useState } from "react"
import {
  IconItalic,
  IconBold,
  IconUnderline,
  IconStrikethrough,
} from "@tabler/icons-react"

import { ToggleGroup, ToggleGroupItem } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestToggleGroup() {
  const [single, setSingle] = useState("center")
  const [multiple, setMultiple] = useState<string[]>(["bold"])

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Single — one active item">
        <ToggleGroup
          type="single"
          value={single}
          onValueChange={(value) => setSingle(value)}
          variant="outline"
        >
          <ToggleGroupItem value="left" aria-label="Left">
            L
          </ToggleGroupItem>
          <ToggleGroupItem value="center" aria-label="Center">
            C
          </ToggleGroupItem>
          <ToggleGroupItem value="right" aria-label="Right">
            R
          </ToggleGroupItem>
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">value → {single}</p>
      </TestSection>

      <TestSection title="Multiple — icons, several active">
        <ToggleGroup
          type="multiple"
          value={multiple}
          onValueChange={setMultiple}
        >
          <ToggleGroupItem value="bold" aria-label="Bold">
            <IconBold />
          </ToggleGroupItem>
          <ToggleGroupItem value="italic" aria-label="Italic">
            <IconItalic />
          </ToggleGroupItem>
          <ToggleGroupItem value="underline" aria-label="Underline">
            <IconUnderline />
          </ToggleGroupItem>
          <ToggleGroupItem value="strikethrough" aria-label="Strikethrough">
            <IconStrikethrough />
          </ToggleGroupItem>
        </ToggleGroup>
        <p className="text-xs text-muted-foreground">
          value → [{multiple.join(", ")}]
        </p>
      </TestSection>
    </div>
  )
}