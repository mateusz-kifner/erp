import { ScrollArea, ScrollBar } from "@bluevoid/ui"

import { TestSection } from "../layout"

const TAGS = Array.from(
  { length: 30 },
  (_, index) => `Tag ${index + 1} — scrollable content`,
)

export default function TestScrollArea() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Vertical — 30 items in a fixed-height area">
        <ScrollArea className="h-60 w-full max-w-md rounded-md border p-4">
          {TAGS.map((tag) => (
            <div key={tag} className="mb-1 text-sm last:mb-0">
              {tag}
            </div>
          ))}
        </ScrollArea>
      </TestSection>

      <TestSection title="Horizontal — wide rows with a horizontal scrollbar">
        <ScrollArea className="w-full max-w-md whitespace-nowrap rounded-md border">
          <div className="flex w-max gap-4 p-4">
            {TAGS.slice(0, 12).map((tag) => (
              <div
                key={tag}
                className="flex h-16 w-40 shrink-0 items-center justify-center rounded-md border bg-muted text-xs"
              >
                {tag.slice(0, 12)}…
              </div>
            ))}
          </div>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </TestSection>
    </div>
  )
}