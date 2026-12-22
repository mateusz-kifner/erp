import { useState } from "react"
import { IconBold, IconItalic, IconUnderline } from "@tabler/icons-react"

import { Toggle } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestToggle() {
  const [bold, setBold] = useState(false)
  const [italic, setItalic] = useState(true)
  const [underline, setUnderline] = useState(false)

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Pressed state — toggle the buttons">
        <div className="flex gap-2">
          <Toggle
            aria-label="Toggle bold"
            pressed={bold}
            onPressedChange={setBold}
          >
            <IconBold />
          </Toggle>
          <Toggle
            aria-label="Toggle italic"
            pressed={italic}
            onPressedChange={setItalic}
          >
            <IconItalic />
          </Toggle>
          <Toggle
            aria-label="Toggle underline"
            pressed={underline}
            onPressedChange={setUnderline}
          >
            <IconUnderline />
          </Toggle>
        </div>
        <p className="text-xs text-muted-foreground">
          bold → {String(bold)} · italic → {String(italic)} · underline →{" "}
          {String(underline)}
        </p>
      </TestSection>

      <TestSection title="Variants, sizes, disabled">
        <div className="flex flex-wrap items-center gap-2">
          <Toggle size="sm" variant="outline" defaultPressed>
            sm outline
          </Toggle>
          <Toggle variant="outline">default outline</Toggle>
          <Toggle size="lg" variant="outline">
            lg outline
          </Toggle>
          <Toggle disabled>disabled</Toggle>
          <Toggle disabled defaultPressed>
            disabled pressed
          </Toggle>
        </div>
      </TestSection>
    </div>
  )
}