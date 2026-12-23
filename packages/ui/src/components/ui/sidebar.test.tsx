// Behavior tests for the Sidebar (SidebarProvider + desktop/mobile shell).
// The observable contract: the desktop sidebar carries data-state
// expanded/collapsed (+ data-collapsible when collapsed), the trigger/rail
// and the Ctrl/Cmd+B shortcut toggle it, every toggle persists
// `sidebar_state` in a cookie, the controlled `open` prop pins the visual
// state while onOpenChange reports intent, collapsible="none" renders a
// plain column, menu buttons expose data-active and their collapsed-state
// tooltip, and on narrow viewports the sidebar becomes a Sheet opened by
// the same trigger.
//
// jsdom note: useIsMobile keys off window.innerWidth (< 768) — the mobile
// tests shadow innerWidth with a descriptor save/restore.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "./sidebar";

afterEach(() => {
  cleanup();
  // the provider persists the sidebar state in a cookie
  document.cookie = "sidebar_state=; path=/; max-age=0";
});

function renderSidebar(props: {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  collapsible?: "offcanvas" | "icon" | "none";
} = {}) {
  render(
    <SidebarProvider
      defaultOpen={props.defaultOpen}
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      <Sidebar collapsible={props.collapsible}>
        <SidebarHeader>
          <span>brand</span>
        </SidebarHeader>
        <SidebarGroup>
          <SidebarGroupLabel>Group</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip="Home tooltip" isActive>
                Home
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton tooltip={{ children: "Settings", side: "right" }}>
                Settings
              </SidebarMenuButton>
              <SidebarMenuBadge>3</SidebarMenuBadge>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarContent>
          <p>sidebar body</p>
        </SidebarContent>
        <SidebarFooter>
          <span>footer</span>
        </SidebarFooter>
      </Sidebar>
      <SidebarTrigger />
      <SidebarRail />
      <SidebarInset>
        <h1>page</h1>
      </SidebarInset>
    </SidebarProvider>,
  );
}

function sidebarEl(): HTMLElement {
  return document.querySelector('[data-slot="sidebar"]') as HTMLElement;
}

function triggerEl(): Element {
  return document.querySelector('[data-sidebar="trigger"]') as Element;
}

function railEl(): Element {
  return document.querySelector('[data-sidebar="rail"]') as Element;
}

/** Let one macrotask run so state flips flush before asserting. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("Sidebar (desktop)", () => {
  it("renders expanded by default with the shell attributes and CSS vars", () => {
    renderSidebar();
    const sidebar = sidebarEl();
    expect(sidebar).toBeTruthy();
    expect(sidebar.getAttribute("data-state")).toBe("expanded");
    expect(sidebar.getAttribute("data-side")).toBe("left");
    expect(sidebar.getAttribute("data-variant")).toBe("sidebar");
    // expanded sidebars record no collapsible mode
    expect(sidebar.getAttribute("data-collapsible")).toBe("");

    const wrapper = document.querySelector(
      '[data-slot="sidebar-wrapper"]',
    ) as HTMLElement;
    expect(wrapper.style.getPropertyValue("--sidebar-width")).toBe("16rem");
    expect(wrapper.style.getPropertyValue("--sidebar-width-icon")).toBe("3rem");

    // the compound slots all ship
    for (const slot of [
      "sidebar-header",
      "sidebar-group",
      "sidebar-group-label",
      "sidebar-menu",
      "sidebar-menu-item",
      "sidebar-menu-button",
      "sidebar-menu-badge",
      "sidebar-content",
      "sidebar-footer",
      "sidebar-inset",
    ]) {
      expect(document.querySelector(`[data-slot="${slot}"]`)).toBeTruthy();
    }
  });

  it("defaultOpen={false} starts collapsed", () => {
    renderSidebar({ defaultOpen: false });
    expect(sidebarEl().getAttribute("data-state")).toBe("collapsed");
    expect(sidebarEl().getAttribute("data-collapsible")).toBe("offcanvas");
  });

  it("the trigger toggles state and persists the sidebar_state cookie", async () => {
    renderSidebar();
    expect(sidebarEl().getAttribute("data-state")).toBe("expanded");

    fireEvent.click(triggerEl());
    await settle();
    expect(sidebarEl().getAttribute("data-state")).toBe("collapsed");
    expect(sidebarEl().getAttribute("data-collapsible")).toBe("offcanvas");
    expect(document.cookie).toContain("sidebar_state=false");

    fireEvent.click(triggerEl());
    await settle();
    expect(sidebarEl().getAttribute("data-state")).toBe("expanded");
    expect(document.cookie).toContain("sidebar_state=true");
  });

  it("the rail toggles too (aria-label 'Toggle Sidebar')", async () => {
    renderSidebar();
    expect(railEl().getAttribute("aria-label")).toBe("Toggle Sidebar");

    fireEvent.click(railEl());
    await settle();
    expect(sidebarEl().getAttribute("data-state")).toBe("collapsed");
  });

  it("Ctrl+B and Meta+B toggle the sidebar; a plain 'b' does nothing", async () => {
    renderSidebar();

    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    await settle();
    expect(sidebarEl().getAttribute("data-state")).toBe("collapsed");

    fireEvent.keyDown(window, { key: "b", metaKey: true });
    await settle();
    expect(sidebarEl().getAttribute("data-state")).toBe("expanded");

    fireEvent.keyDown(window, { key: "b" });
    await settle();
    expect(sidebarEl().getAttribute("data-state")).toBe("expanded");
  });

  it("the controlled open prop pins the visual state while onOpenChange reports intent", async () => {
    const onOpenChange = vi.fn();
    renderSidebar({ open: false, onOpenChange });
    expect(sidebarEl().getAttribute("data-state")).toBe("collapsed");

    fireEvent.click(triggerEl());
    await settle();

    // intent reported, but the pinned prop keeps it collapsed
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(sidebarEl().getAttribute("data-state")).toBe("collapsed");
  });

  it('collapsible="none" renders a plain column without state attributes', () => {
    renderSidebar({ collapsible: "none" });
    const sidebar = sidebarEl();
    expect(sidebar).toBeTruthy();
    expect(sidebar.hasAttribute("data-state")).toBe(false);
    expect(screen.getByText("sidebar body")).toBeTruthy();
  });

  it("menu buttons expose data-active and their tooltip is hidden while expanded, shown while collapsed", async () => {
    renderSidebar();

    const home = screen.getByRole("button", { name: "Home" });
    expect(home.getAttribute("data-active")).toBe("true");
    expect(home.getAttribute("data-size")).toBe("default");

    // expanded: the tooltip content exists but is hidden (state !== collapsed)
    fireEvent.focus(home);
    await settle();
    const tooltipExpanded = document.querySelector('[role="tooltip"]');
    expect(tooltipExpanded).toBeTruthy();
    expect(tooltipExpanded?.getAttribute("hidden")).toBe("");
    expect(tooltipExpanded?.textContent).toBe("Home tooltip");
    fireEvent.blur(home);
    await settle();

    // collapsed: the same tooltip becomes visible
    fireEvent.click(triggerEl());
    await settle();
    fireEvent.focus(home);
    await settle();
    const tooltipCollapsed = document.querySelector('[role="tooltip"]');
    expect(tooltipCollapsed).toBeTruthy();
    expect(tooltipCollapsed?.hasAttribute("hidden")).toBe(false);
  });

  it("the object-form tooltip reaches TooltipContent (side passes through)", async () => {
    renderSidebar();
    const settings = screen.getByRole("button", { name: "Settings" });
    fireEvent.focus(settings);
    await settle();
    const tooltip = document.querySelector('[role="tooltip"]');
    expect(tooltip?.textContent).toBe("Settings");
    // side="right" is what the wrapper ships for the object form
    expect(tooltip?.getAttribute("data-side")).toBe("right");
  });
});

describe("Sidebar (mobile)", () => {
  const innerWidthDescriptor = Object.getOwnPropertyDescriptor(
    window,
    "innerWidth",
  );

  function asMobile() {
    Object.defineProperty(window, "innerWidth", {
      value: 500,
      configurable: true,
    });
  }

  function restoreWidth() {
    if (innerWidthDescriptor) {
      Object.defineProperty(window, "innerWidth", innerWidthDescriptor);
    }
  }

  afterEach(restoreWidth);

  it("renders a Sheet sidebar; the trigger opens it as a dialog", async () => {
    asMobile();
    renderSidebar();
    await settle();

    // nothing visible until opened — the sheet content is not mounted
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(triggerEl());
    await settle();

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(screen.getByText("sidebar body")).toBeTruthy();
    expect(screen.getByText("brand")).toBeTruthy();
  });
});
