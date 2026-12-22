import {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestContextMenu() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Right-click the area below">
        <ContextMenu>
          <ContextMenuTrigger className="flex h-40 w-full max-w-md items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
            Right click here
          </ContextMenuTrigger>
          <ContextMenuContent className="w-56">
            <ContextMenuItem inset>
              Back
              <ContextMenuShortcut>⌘[</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem inset>
              Forward
              <ContextMenuShortcut>⌘]</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem inset>
              Reload
              <ContextMenuShortcut>⌘R</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuLabel className="text-xs text-muted-foreground">
              View
            </ContextMenuLabel>
            <ContextMenuGroup>
              <ContextMenuCheckboxItem defaultChecked>
                Show side bar
              </ContextMenuCheckboxItem>
              <ContextMenuRadioGroup value="dark">
                <ContextMenuRadioItem value="light">
                  Light theme
                </ContextMenuRadioItem>
                <ContextMenuRadioItem value="dark">
                  Dark theme
                </ContextMenuRadioItem>
                <ContextMenuRadioItem value="system">
                  System theme
                </ContextMenuRadioItem>
              </ContextMenuRadioGroup>
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <ContextMenuSub>
              <ContextMenuSubTrigger>More Tools</ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-44">
                <ContextMenuItem>Save Page…</ContextMenuItem>
                <ContextMenuItem>Create Bookmark…</ContextMenuItem>
                <ContextMenuSub>
                  <ContextMenuSubTrigger>More Shipping options</ContextMenuSubTrigger>
                  <ContextMenuSubContent className="w-44">
                    <ContextMenuItem>Delivery Express</ContextMenuItem>
                    <ContextMenuItem>Delivery Global</ContextMenuItem>
                  </ContextMenuSubContent>
                </ContextMenuSub>
              </ContextMenuSubContent>
            </ContextMenuSub>
          </ContextMenuContent>
        </ContextMenu>
      </TestSection>
    </div>
  )
}