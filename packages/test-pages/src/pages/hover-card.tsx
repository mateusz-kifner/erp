import { IconBook } from "@tabler/icons-react"

import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestHoverCard() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Hover the trigger">
        <HoverCard>
          <HoverCardTrigger className="flex w-fit cursor-default items-center gap-2 font-medium text-primary underline-offset-4 hover:underline">
            <IconBook className="size-4" />
            @bluevoid/erp
          </HoverCardTrigger>
          <HoverCardContent className="w-80">
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">BlueVoid ERP</p>
              <p className="text-sm text-muted-foreground">
                The monorepo ERP frontend — TanStack Start app, shared
                @bluevoid/ui component package and feature plugins.
              </p>
              <p className="text-xs text-muted-foreground">
                Hover cards open on hover/focus and stay open while the pointer
                moves into the card.
              </p>
            </div>
          </HoverCardContent>
        </HoverCard>
      </TestSection>
    </div>
  )
}