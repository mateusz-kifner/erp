import { IconAlertCircle, IconLoader2 } from "@tabler/icons-react"
import { useState } from "react"

import { Button } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestButton() {
  const [clicks, setClicks] = useState(0)

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Variants">
        <div className="flex flex-wrap gap-2">
          <Button>Default</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="link">Link</Button>
        </div>
      </TestSection>

      <TestSection title="Sizes">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm">Small</Button>
          <Button>Default</Button>
          <Button size="lg">Large</Button>
          <Button size="icon" aria-label="Icon button">
            <IconAlertCircle />
          </Button>
        </div>
      </TestSection>

      <TestSection title="Disabled">
        <div className="flex flex-wrap gap-2">
          <Button disabled>Default</Button>
          <Button variant="secondary" disabled>
            Secondary
          </Button>
          <Button variant="outline" disabled>
            Outline
          </Button>
          <Button variant="ghost" disabled>
            Ghost
          </Button>
          <Button variant="link" disabled>
            Link
          </Button>
        </div>
      </TestSection>

      <TestSection title="Interactive">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setClicks((count) => count + 1)}>
            Clicked {clicks} {clicks === 1 ? "time" : "times"}
          </Button>
          <Button
            variant="outline"
            onClick={() => setClicks(0)}
            disabled={clicks === 0}
          >
            Reset
          </Button>
          <Button variant="outline" disabled>
            <IconLoader2 className="animate-spin" />
            Working…
          </Button>
          <Button asChild variant="secondary">
            <a
              href="https://ui.shadcn.com/docs/components/button"
              target="_blank"
              rel="noreferrer"
            >
              asChild → anchor
            </a>
          </Button>
        </div>
      </TestSection>
    </div>
  )
}