// Ported from the legacy app
// (src/page-components/erp/settings/shadcn/TestScrollArea.tsx) — stage F.
// Step 6.7 verification fix (recorded): the legacy map returned keyless
// shorthand fragments (`<>` with the key on the inner div) — React's
// "unique key" warning fired on every /erp/settings/shadcn render. The key
// now rides a keyed <Fragment> (the actual list item). Same DOM, warning gone.
import { Fragment } from "react"
import { ScrollArea } from "@/components/ui/ScrollArea"
import { lorem } from "../lorem"
import { Separator } from "@/components/ui/Separator"

const tags = Array.from({ length: 50 }).map(
  (_, i, a) => `v1.2.0-beta.${a.length - i}`
)

function TestScrollArea() {
  return (
    <>
      <ScrollArea className="h-[200px] w-[350px] rounded-md border p-4">
        {lorem}
        {lorem}
      </ScrollArea>
      <ScrollArea className="h-72 w-48 rounded-md border">
        <div className="p-4">
          <h4 className="mb-4 font-medium text-sm leading-none">Tags</h4>
          {tags.map((tag, index) => (
            <Fragment key={`TestScrollArea${tag}__${index}`}>
              <div className="text-sm">
                {tag}
              </div>
              <Separator className="my-2" />
            </Fragment>
          ))}
        </div>
      </ScrollArea>
    </>
  )
}

export default TestScrollArea
