// 6.5 B5 (plan §7.5, C11) — gallery demo for the ToggleGroup primitive
// (B1): the calendar's single-select shape (outline, joined spacing 0,
// icons + accessible names) and a multiple-select text group.
import { IconCalendarMonth, IconCalendarWeek } from "@tabler/icons-react"
import { useState } from "react"

import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/components/ui/ToggleGroup"
import { Card } from "@/components/ui/Card"

function TestToggleGroup() {
  const [view, setView] = useState("month")

  return (
    <Card className="bg-white p-2 dark:bg-stone-950">
      <div className="flex flex-col gap-3">
        <ToggleGroup
          type="single"
          value={view}
          onValueChange={(val) => {
            if (val) setView(val)
          }}
          variant="outline"
          spacing={0}
        >
          <ToggleGroupItem value="month" aria-label="Month view">
            <IconCalendarMonth />
          </ToggleGroupItem>
          <ToggleGroupItem value="week" aria-label="Week view">
            <IconCalendarWeek />
          </ToggleGroupItem>
        </ToggleGroup>
        <ToggleGroup type="multiple" defaultValue={["bold"]}>
          <ToggleGroupItem value="bold">Bold</ToggleGroupItem>
          <ToggleGroupItem value="italic">Italic</ToggleGroupItem>
        </ToggleGroup>
      </div>
    </Card>
  )
}

export default TestToggleGroup