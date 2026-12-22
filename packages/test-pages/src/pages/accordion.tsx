import { useState } from "react"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestAccordion() {
  const [openItems, setOpenItems] = useState<string[]>(["item-2"])

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Single — collapsible (uncontrolled)">
        <Accordion
          type="single"
          collapsible
          defaultValue="item-1"
          className="w-full max-w-md"
        >
          <AccordionItem value="item-1">
            <AccordionTrigger>Is it accessible?</AccordionTrigger>
            <AccordionContent>
              Yes. It adheres to the WAI-ARIA design pattern.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="item-2">
            <AccordionTrigger>Is it styled?</AccordionTrigger>
            <AccordionContent>
              Yes. It comes with default styles that match the other
              components&apos; aesthetics.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="item-3">
            <AccordionTrigger>Is it animated?</AccordionTrigger>
            <AccordionContent>
              Yes. It&apos;s animated by default, but you can disable it with
              the <code>forceMount</code> prop.
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </TestSection>

      <TestSection title="Multiple — controlled (open items tracked below)">
        <Accordion
          type="multiple"
          value={openItems}
          onValueChange={setOpenItems}
          className="w-full max-w-md"
        >
          <AccordionItem value="item-1">
            <AccordionTrigger>Collapsible 1</AccordionTrigger>
            <AccordionContent>Content 1.</AccordionContent>
          </AccordionItem>
          <AccordionItem value="item-2">
            <AccordionTrigger>Collapsible 2</AccordionTrigger>
            <AccordionContent>Content 2.</AccordionContent>
          </AccordionItem>
        </Accordion>
        <p className="text-xs text-muted-foreground">
          onValueChange → [{openItems.join(", ")}]
        </p>
      </TestSection>
    </div>
  )
}