import { Button, SimpleTooltip } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestSimpleTooltip() {
  return (
    <div className="flex flex-col gap-8">
      <TestSection title="Hover the triggers — the CSS tooltip reveals on hover">
        <div className="flex flex-wrap items-center gap-8 pt-6">
          <SimpleTooltip tooltip="I am a tooltip" position="top">
            <Button variant="outline">top</Button>
          </SimpleTooltip>
          <SimpleTooltip tooltip="I am a tooltip" position="bottom">
            <Button variant="outline">bottom</Button>
          </SimpleTooltip>
          <SimpleTooltip tooltip="I am a tooltip" position="left">
            <Button variant="outline">left</Button>
          </SimpleTooltip>
          <SimpleTooltip tooltip="I am a tooltip" position="right">
            <Button variant="outline">right</Button>
          </SimpleTooltip>
        </div>
      </TestSection>

      <TestSection title="classNameTooltip — feeding the theme.css position rule">
        <div className="flex flex-wrap items-center gap-8 pt-6">
          <SimpleTooltip
            tooltip="Positioned by .tooltip-text-top-center"
            classNameTooltip="tooltip-text-top-center"
          >
            <Button variant="outline">top-center</Button>
          </SimpleTooltip>
          <SimpleTooltip
            tooltip="Positioned by .tooltip-text-bottom-center"
            classNameTooltip="tooltip-text-bottom-center"
          >
            <Button variant="outline">bottom-center</Button>
          </SimpleTooltip>
          <SimpleTooltip tooltip="Longer tooltip content with more text" delay="delay-0">
            <Button variant="outline">delay-0</Button>
          </SimpleTooltip>
          <SimpleTooltip tooltip="This tooltip is disabled" disabled>
            <Button variant="outline">disabled</Button>
          </SimpleTooltip>
        </div>
      </TestSection>

      <p className="max-w-prose text-xs text-muted-foreground">
        Observation (recorded, not changed): the verbatim port concatenates
        position/align onto the previous class token (
        {"dark:text-stone-200{position}-{align}"}), so the default usage never
        matches the theme.css &quot;.tooltip-text-*&quot; position rules — the
        tooltip reveals on hover but keeps its flow position. Passing the rule
        through classNameTooltip (second row) positions it as designed.
      </p>
    </div>
  )
}