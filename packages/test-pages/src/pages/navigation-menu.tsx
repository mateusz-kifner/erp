import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
  navigationMenuTriggerStyle,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestNavigationMenu() {
  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Hover / focus the triggers — the viewport follows">
        <NavigationMenu className="w-fit">
          <NavigationMenuList>
            <NavigationMenuItem>
              <NavigationMenuTrigger>Getting started</NavigationMenuTrigger>
              <NavigationMenuContent>
                <ul className="grid w-90 gap-2 p-4 md:w-100 md:grid-cols-2">
                  <li>
                    <NavigationMenuLink className="flex flex-col gap-1 rounded-md border p-3 hover:bg-accent">
                      <span className="text-sm font-medium">Introduction</span>
                      <span className="text-xs text-muted-foreground">
                        Building components, one page at a time.
                      </span>
                    </NavigationMenuLink>
                  </li>
                  <li>
                    <NavigationMenuLink className="flex flex-col gap-1 rounded-md border p-3 hover:bg-accent">
                      <span className="text-sm font-medium">Installation</span>
                      <span className="text-xs text-muted-foreground">
                        How to install and set up.
                      </span>
                    </NavigationMenuLink>
                  </li>
                </ul>
              </NavigationMenuContent>
            </NavigationMenuItem>
            <NavigationMenuItem>
              <NavigationMenuLink
                href="/test"
                className={navigationMenuTriggerStyle()}
              >
                Docs
              </NavigationMenuLink>
            </NavigationMenuItem>
            <NavigationMenuItem>
              <NavigationMenuTrigger>Components</NavigationMenuTrigger>
              <NavigationMenuContent>
                <ul className="grid w-90 gap-2 p-4 md:w-100 md:grid-cols-2 lg:grid-cols-3">
                  {["Alert", "Badge", "Button", "Card", "Input", "Table"].map(
                    (name) => (
                      <li key={name}>
                        <NavigationMenuLink
                          href="/test"
                          className="block rounded-md border p-3 text-sm font-medium hover:bg-accent"
                        >
                          {name}
                        </NavigationMenuLink>
                      </li>
                    ),
                  )}
                </ul>
              </NavigationMenuContent>
            </NavigationMenuItem>
          </NavigationMenuList>
          <NavigationMenuViewport />
        </NavigationMenu>
      </TestSection>
    </div>
  )
}