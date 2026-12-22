import { useState } from "react"
import {
  IconCalendar,
  IconHome,
  IconSettings,
  IconUser,
} from "@tabler/icons-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarSeparator,
  SidebarTrigger,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

const NAV = [
  { label: "Home", icon: IconHome },
  { label: "Inbox", icon: IconCalendar },
  { label: "Search", icon: IconUser },
]

export default function TestSidebar() {
  const [active, setActive] = useState("Home")

  return (
    <div className="flex flex-col gap-6">
      <TestSection title="Provider + Sidebar + Inset — trigger and rail toggle it">
        <div className="h-105 overflow-hidden rounded-md border">
          <SidebarProvider className="h-full">
            <Sidebar collapsible="icon">
              <SidebarHeader>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton size="lg" asChild>
                      <a href="/test">
                        <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                          BV
                        </div>
                        <div className="grid flex-1 text-left text-sm leading-tight">
                          <span className="truncate font-medium">
                            BlueVoid ERP
                          </span>
                          <span className="truncate text-xs text-muted-foreground">
                            component demos
                          </span>
                        </div>
                      </a>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarHeader>
              <SidebarContent>
                <SidebarGroup>
                  <SidebarGroupLabel>Application</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {NAV.map((item) => (
                        <SidebarMenuItem key={item.label}>
                          <SidebarMenuButton
                            tooltip={item.label}
                            isActive={active === item.label}
                            onClick={() => setActive(item.label)}
                          >
                            <item.icon />
                            <span>{item.label}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              </SidebarContent>
              <SidebarFooter>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton tooltip="Settings">
                      <IconSettings />
                      <span>Settings</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarFooter>
            </Sidebar>
            <SidebarInset>
              <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
                <SidebarTrigger className="-ml-1" />
                <SidebarSeparator orientation="vertical" className="h-4" />
                <span className="text-sm font-medium">Test canvas</span>
              </header>
              <div className="flex-1 p-4 text-sm text-muted-foreground">
                The inset area. The trigger collapses the sidebar to icons
                (collapsible=&quot;icon&quot;); the rail click toggles it too.
                Below the md breakpoint the sidebar becomes a Sheet. Active
                item → {active}.
              </div>
            </SidebarInset>
            <SidebarRail />
          </SidebarProvider>
        </div>
      </TestSection>
    </div>
  )
}