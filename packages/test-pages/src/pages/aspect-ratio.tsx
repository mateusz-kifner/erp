import { useState } from "react"

import { AspectRatio } from "@bluevoid/ui"

import { TestSection } from "../layout"

const RATIOS = [
  { label: "16 / 9", value: 16 / 9 },
  { label: "4 / 3", value: 4 / 3 },
  { label: "1 / 1", value: 1 },
  { label: "2 / 1", value: 2 },
]

export default function TestAspectRatio() {
  const [ratioValue, setRatioValue] = useState(16 / 9)
  const active = RATIOS.find((item) => item.value === ratioValue)

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Ratio switcher">
        <div className="flex flex-wrap gap-2">
          {RATIOS.map((item) => (
            <button
              key={item.label}
              type="button"
              className="rounded-md border px-3 py-1 text-sm hover:bg-accent data-[active=true]:border-primary data-[active=true]:text-primary"
              data-active={active === item}
              onClick={() => setRatioValue(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <AspectRatio
          ratio={ratioValue}
          className="w-full max-w-md rounded-md border bg-muted"
        >
          <div className="flex h-full w-full items-center justify-center text-sm text-muted-foreground">
            {active?.label}
          </div>
        </AspectRatio>
      </TestSection>
    </div>
  )
}