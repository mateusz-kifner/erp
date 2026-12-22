import { useState } from "react"

import { Button, Progress } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestProgress() {
  const [value, setValue] = useState(40)

  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <TestSection title="Controlled — buttons / slider drive the value">
        <Progress value={value} />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setValue(Math.max(0, value - 10))}
          >
            -10
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setValue(Math.min(100, value + 10))}
          >
            +10
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setValue(0)}>
            Reset
          </Button>
          <span className="text-xs text-muted-foreground">{value}%</span>
        </div>
      </TestSection>
    </div>
  )
}