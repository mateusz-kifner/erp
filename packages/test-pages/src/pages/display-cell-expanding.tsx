import { IconLink, IconPhoto } from "@tabler/icons-react"

import { DisplayCellExpanding } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestDisplayCellExpanding() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Sections + growing content">
        <div className="flex w-full max-w-md flex-col gap-2">
          <DisplayCellExpanding
            leftSection={<IconPhoto className="size-4" />}
            rightSection={<span className="text-xs">image/png</span>}
          >
            Attachment
          </DisplayCellExpanding>
          <DisplayCellExpanding
            leftSection={<IconLink className="size-4" />}
            rightSection={<span className="text-xs">external</span>}
          >
            A link cell whose content grows to fill the available width while
            the sections stay pinned to the edges.
          </DisplayCellExpanding>
        </div>
      </TestSection>

      <TestSection title="Narrow container — the content keeps expanding">
        <div className="w-64">
          <DisplayCellExpanding rightSection="→">
            Squeezed but expanding
          </DisplayCellExpanding>
        </div>
      </TestSection>
    </div>
  )
}