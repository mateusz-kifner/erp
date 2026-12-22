import { useState } from "react"

import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestCollapsible() {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Controlled — the button toggles the content">
        <Collapsible
          open={open}
          onOpenChange={setOpen}
          className="w-full max-w-sm rounded-md border p-4"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold">@radix-ui/primitive</h4>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm">
                {open ? "Hide" : "Show"}
              </Button>
            </CollapsibleTrigger>
          </div>
          <div className="text-xs text-muted-foreground">
            Can I use it with others? open → {String(open)}
          </div>
          <CollapsibleContent className="text-sm">
            <p className="pt-2 leading-relaxed">
              Yes. The collapsible primitive can be used as the basis for
              comboboxes, accordions and any show/hide reveal — the animation
              comes from the data-[state] attributes.
            </p>
          </CollapsibleContent>
        </Collapsible>
      </TestSection>
    </div>
  )
}