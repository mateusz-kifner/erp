import { IconAlertCircle, IconPhoto } from "@tabler/icons-react"

import { DisplayCell } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestDisplayCell() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Plain + sections">
        <div className="flex w-full max-w-md flex-col gap-2">
          <DisplayCell>Plain cell content</DisplayCell>
          <DisplayCell
            leftSection={<IconPhoto className="size-4" />}
            rightSection={<span className="text-xs">12 MB</span>}
          >
            Quarterly report.pdf
          </DisplayCell>
          <DisplayCell
            leftSection={<IconAlertCircle className="size-4" />}
            rightSection={<span className="text-xs text-destructive">!</span>}
          >
            Validation error message
          </DisplayCell>
        </div>
      </TestSection>

      <TestSection title="Multiline / long content">
        <DisplayCell className="h-auto w-full max-w-md py-2">
          Long cell content that wraps onto multiple lines instead of being
          truncated — the cell keeps its rounded bordered input look.
        </DisplayCell>
      </TestSection>

      <p className="max-w-prose text-xs text-muted-foreground">
        Note: the ported component accepts focus / disabled / error props for
        API compatibility with the legacy cell, but this port renders them as
        no-ops (the legacy stone/gray styling is kept verbatim).
      </p>
    </div>
  )
}