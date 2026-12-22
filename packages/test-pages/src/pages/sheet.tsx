import {
  Button,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

const SIDES = ["top", "right", "bottom", "left"] as const

export default function TestSheet() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="All four sides — open one">
        <div className="flex flex-wrap gap-2">
          {SIDES.map((side) => (
            <Sheet key={side}>
              <SheetTrigger asChild>
                <Button variant={side === "top" ? "default" : "outline"}>
                  Side: {side}
                </Button>
              </SheetTrigger>
              <SheetContent side={side}>
                <SheetHeader>
                  <SheetTitle>Review your submission</SheetTitle>
                  <SheetDescription>
                    Make changes and click save when you&apos;re done.
                  </SheetDescription>
                </SheetHeader>
                <div className="flex-1 overflow-y-auto p-4 text-sm text-muted-foreground">
                  The sheet slides in from the {side} edge (vaul-powered).
                </div>
                <SheetFooter>
                  <SheetClose asChild>
                    <Button>Save changes</Button>
                  </SheetClose>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          ))}
        </div>
      </TestSection>
    </div>
  )
}