import { Badge } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestBadge() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Variants">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="destructive">Destructive</Badge>
          <Badge variant="outline">Outline</Badge>
        </div>
      </TestSection>

      <TestSection title="asChild — badge as a link">
        <Badge asChild className="cursor-pointer">
          <a
            href="https://ui.shadcn.com/docs/components/badge"
            target="_blank"
            rel="noreferrer"
          >
            @shadcn/ui docs
          </a>
        </Badge>
      </TestSection>
    </div>
  )
}