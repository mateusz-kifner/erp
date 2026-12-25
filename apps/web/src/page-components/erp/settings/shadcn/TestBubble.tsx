// 6.5 B5 (plan §7.5, C11) — gallery demo for the Bubble primitive (B1):
// the three shapes the chat thread uses (own = default/end, other =
// muted/start) + the ghost variant. The step-3 pattern: a Card wrapper;
// the page provides the section heading (ShadcnPage UIElements).
import { Bubble, BubbleContent } from "@/components/ui/Bubble"
import { Card } from "@/components/ui/Card"

function TestBubble() {
  return (
    <Card className="bg-white p-2 dark:bg-stone-950">
      <div className="flex w-full flex-col gap-2">
        <Bubble variant="default" align="end" className="max-w-xs">
          <BubbleContent>
            Own message — right-aligned (variant default).
          </BubbleContent>
        </Bubble>
        <Bubble variant="muted" align="start" className="max-w-xs">
          <BubbleContent>
            Other message — left-aligned (variant muted).
          </BubbleContent>
        </Bubble>
        <Bubble variant="ghost" align="start" className="max-w-xs">
          <BubbleContent>
            Ghost variant — no bubble chrome, plain text block.
          </BubbleContent>
        </Bubble>
      </div>
    </Card>
  )
}

export default TestBubble