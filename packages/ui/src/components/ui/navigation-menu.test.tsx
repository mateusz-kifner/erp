// Behavior tests for the NavigationMenu (radix navigation-menu primitive
// behind the shadcn wrapper). The observable contract: the trigger toggles
// open state on click (data-state + aria-expanded), the opened content
// mounts inside the Viewport (which itself only exists while open), Escape
// closes, and the viewport={false} variant renders content without the
// viewport shell. The trigger style helper is a cva contract.
//
// jsdom note: radix opens nav-menu content on pointer hover in real
// browsers; jsdom's synthetic pointer events do not carry the pointerType
// radix checks, so these tests drive the click/toggle path (a synthetic
// Enter keydown does not open — radix has no keydown handler; real browsers
// open via native button activation → click). NavigationMenuIndicator is
// NOT covered: radix only mounts it once it can measure the active
// trigger's position (ResizeObserver + offsetLeft/Width), which jsdom
// cannot provide.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from "./navigation-menu";

afterEach(cleanup);

/** Let one macrotask run: radix mounts the content through a Presence
 * transition, so assertions after opening settle one tick. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderNavMenu(props: { viewport?: boolean } = {}) {
  render(
    <NavigationMenu viewport={props.viewport}>
      <NavigationMenuList>
        <NavigationMenuItem>
          <NavigationMenuTrigger>Products</NavigationMenuTrigger>
          <NavigationMenuContent>
            <NavigationMenuLink href="/products/a">Link A</NavigationMenuLink>
            <NavigationMenuLink href="/products/b">Link B</NavigationMenuLink>
          </NavigationMenuContent>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>,
  );
}

function trigger() {
  return screen.getByRole("button", { name: /Products/ });
}

describe("NavigationMenu", () => {
  it("starts closed: no content, viewport not mounted", () => {
    renderNavMenu();
    expect(trigger().getAttribute("data-state")).toBe("closed");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(
      document.querySelector('[data-slot="navigation-menu-content"]'),
    ).toBeNull();
    // the viewport only mounts while something is open
    expect(
      document.querySelector('[data-slot="navigation-menu-viewport"]'),
    ).toBeNull();
  });

  it("clicking the trigger opens the content inside the viewport", async () => {
    renderNavMenu();
    fireEvent.click(trigger());
    await settle();

    expect(trigger().getAttribute("data-state")).toBe("open");
    expect(trigger().getAttribute("aria-expanded")).toBe("true");

    const viewport = document.querySelector(
      '[data-slot="navigation-menu-viewport"]',
    ) as HTMLElement;
    expect(viewport).toBeTruthy();
    expect(viewport.getAttribute("data-state")).toBe("open");

    const content = document.querySelector(
      '[data-slot="navigation-menu-content"]',
    );
    expect(content).toBeTruthy();
    // the opened content renders inside the viewport shell
    expect(viewport.contains(content)).toBe(true);
    expect(screen.getByRole("link", { name: "Link A" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Link B" })).toBeTruthy();
  });

  it("clicking the trigger again closes it", async () => {
    renderNavMenu();
    fireEvent.click(trigger());
    await settle();
    expect(trigger().getAttribute("data-state")).toBe("open");

    fireEvent.click(trigger());
    await settle();

    expect(trigger().getAttribute("data-state")).toBe("closed");
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(
      document.querySelector('[data-slot="navigation-menu-viewport"]'),
    ).toBeNull();
  });

  it("Escape closes the open menu", async () => {
    renderNavMenu();
    fireEvent.click(trigger());
    await settle();
    expect(trigger().getAttribute("data-state")).toBe("open");

    fireEvent.keyDown(document, { key: "Escape" });
    await settle();

    expect(trigger().getAttribute("data-state")).toBe("closed");
  });

  it("a synthetic Enter keydown does not open (radix has no keydown handler — real browsers open via native button activation → click, which jsdom does not simulate)", async () => {
    renderNavMenu();
    fireEvent.keyDown(trigger(), { key: "Enter" });
    await settle();

    expect(trigger().getAttribute("data-state")).toBe("closed");
    expect(
      document.querySelector('[data-slot="navigation-menu-content"]'),
    ).toBeNull();
  });

  it("viewport={false} renders the content without the viewport shell", async () => {
    renderNavMenu({ viewport: false });
    fireEvent.click(trigger());
    await settle();

    expect(
      document.querySelector('[data-slot="navigation-menu-viewport"]'),
    ).toBeNull();
    const content = document.querySelector(
      '[data-slot="navigation-menu-content"]',
    );
    expect(content).toBeTruthy();
    expect(screen.getByRole("link", { name: "Link A" })).toBeTruthy();
  });

  it("navigationMenuTriggerStyle is a cva contract", () => {
    const base = navigationMenuTriggerStyle();
    expect(base).toContain("inline-flex");
    expect(navigationMenuTriggerStyle({ class: "extra" })).toContain("extra");
  });
});
