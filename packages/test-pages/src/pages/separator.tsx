import { Separator } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestSeparator() {
  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <TestSection title="Horizontal">
        <div className="flex flex-col gap-1">
          <div className="space-y-1">
            <h4 className="text-sm leading-none font-medium">Radix Primitives</h4>
            <p className="text-sm text-muted-foreground">
              An open-source UI component library.
            </p>
          </div>
          <Separator className="my-2" />
          <div className="flex h-5 items-center space-x-4 text-sm">
            <div>Blog</div>
            <Separator orientation="vertical" />
            <div>Docs</div>
            <Separator orientation="vertical" />
            <div>Source</div>
          </div>
        </div>
      </TestSection>

      <TestSection title="Vertical — inside a row">
        <div className="flex h-5 items-center gap-3 text-sm">
          <span>Docs</span>
          <Separator orientation="vertical" />
          <span>Source</span>
          <Separator orientation="vertical" />
          <span>Website</span>
        </div>
      </TestSection>
    </div>
  )
}