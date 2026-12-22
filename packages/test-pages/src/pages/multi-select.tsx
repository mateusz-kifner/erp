import { MultiSelect } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestMultiSelect() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="MultiSelect — pick frameworks (preselected: Astro)">
        <div className="w-full max-w-sm">
          <MultiSelect />
        </div>
        <p className="max-w-prose text-xs text-muted-foreground">
          The component is self-contained: it owns its selection state and the
          FRAMEWORKS options are hardcoded in the port (the legacy
          &quot;FancyMultiSelect&quot; example, kept behaviorally verbatim —
          including the preselected Astro badge). Click a badge&apos;s ✕ to
          unselect; type to filter; Backspace on an empty input pops the last
          selection.
        </p>
      </TestSection>
    </div>
  )
}