import { Checkbox, Input, Label, Switch } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestLabel() {
  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <TestSection title="Label + form control">
        <div className="flex items-center gap-2">
          <Checkbox id="label-terms" />
          <Label htmlFor="label-terms">Accept terms and conditions</Label>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="label-switch" />
          <Label htmlFor="label-switch">Enable notifications</Label>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="label-input">API key</Label>
          <Input id="label-input" placeholder="sk-…" />
        </div>
      </TestSection>

      <TestSection title="Disabled label">
        <Label htmlFor="label-disabled" className="text-muted-foreground">
          <span className="line-through">Unavailable field</span>
        </Label>
        <Input id="label-disabled" disabled placeholder="Disabled" />
      </TestSection>
    </div>
  )
}