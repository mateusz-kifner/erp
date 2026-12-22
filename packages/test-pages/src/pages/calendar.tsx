import { useState } from "react"

import { Button, Calendar } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestCalendar() {
  const [selected, setSelected] = useState<Date | undefined>(new Date())
  const [months, setMonths] = useState(1)

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Single mode — controlled selection">
        <Calendar
          mode="single"
          selected={selected}
          onSelect={setSelected}
          numberOfMonths={months}
          className="rounded-md border"
        />
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs text-muted-foreground">
            selected →{" "}
            {selected === undefined
              ? "none"
              : selected.toLocaleDateString(undefined, {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setMonths(months === 1 ? 2 : 1)}
          >
            {months} month{months === 1 ? "" : "s"} — click to toggle
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelected(undefined)}
            disabled={selected === undefined}
          >
            Clear
          </Button>
        </div>
      </TestSection>
    </div>
  )
}