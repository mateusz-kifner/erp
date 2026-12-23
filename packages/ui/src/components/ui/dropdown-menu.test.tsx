// Behavior tests for the DropdownMenu (radix menu primitive 2.3.x). The
// observable contract: the trigger opens a menu portal (pointerdown or
// keyboard — the 2.3.x trigger listens for pointerdown/Enter/Space/
// ArrowDown, NOT click), items report selection through onSelect and
// close the menu, checkbox/radio items carry and toggle their data-state,
// Escape dismisses, and disabled items/triggers ignore interaction.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu";

afterEach(cleanup);

/** Let one macrotask run: dismissable-layer (radix >= 1.2) registers its
 * document-level pointerdown listener inside a setTimeout(0) after mount. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function openMenu(trigger: HTMLElement) {
  // keyboard open: the 2.3.x trigger toggles on Enter/Space/ArrowDown
  // (a synthetic pointerdown carries no `button`, so click/pointer paths
  // cannot open it in jsdom)
  fireEvent.keyDown(trigger, { key: "Enter" });
}

function renderMenu(props: { onOpenChange?: (open: boolean) => void } = {}) {
  const onOpenChange = props.onOpenChange ?? vi.fn();
  const onSelect = vi.fn();
  render(
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button type="button">actions</button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>My Menu</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onSelect}>
            New Tab
            <DropdownMenuShortcut>⌘T</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem disabled>
            <DropdownMenuShortcut>⇧⌘P</DropdownMenuShortcut>
            Save
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>More Tools</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem onSelect={onSelect}>Sub Item</DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  return { onOpenChange, onSelect };
}

describe("DropdownMenu", () => {
  it("opens from the trigger with label, items and shortcut text", () => {
    renderMenu();
    const trigger = screen.getByRole("button", { name: "actions" });
    expect(screen.queryByText("New Tab")).toBeNull();

    openMenu(trigger);

    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByText("My Menu")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /New Tab/ })).toBeTruthy();
    expect(screen.getByText("⌘T")).toBeTruthy();
    // the trigger reports the open state (grabbed before the menu's
    // hideOthers() aria-hides the app root around the portal)
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("a disabled trigger never opens the menu", () => {
    // disabled must live on DropdownMenuTrigger itself for radix's
    // internal guard to see it (an asChild'd button's native disabled is
    // invisible to the handler and jsdom dispatches synthetic events to
    // disabled nodes anyway)
    render(
      <DropdownMenu>
        <DropdownMenuTrigger disabled>actions</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>New Tab</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    const trigger = screen.getByRole("button", { name: "actions" });
    expect(trigger.hasAttribute("disabled")).toBe(true);

    openMenu(trigger);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("selecting an item reports onSelect and closes the menu", () => {
    const { onOpenChange, onSelect } = renderMenu();
    openMenu(screen.getByRole("button", { name: "actions" }));

    fireEvent.click(screen.getByRole("menuitem", { name: /New Tab/ }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("disabled items are marked and ignore selection", () => {
    const { onSelect } = renderMenu();
    openMenu(screen.getByRole("button", { name: "actions" }));

    const save = screen.getByRole("menuitem", { name: /Save/ });
    expect(save.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(save);
    expect(onSelect).not.toHaveBeenCalled();
    // menu stays open on a disabled item
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("closes on Escape", () => {
    const { onOpenChange } = renderMenu();
    openMenu(screen.getByRole("button", { name: "actions" }));

    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("closes on an outside pointerdown", async () => {
    renderMenu();
    openMenu(screen.getByRole("button", { name: "actions" }));

    await settle();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("checkbox items toggle their data-state through onCheckedChange", () => {
    const onCheckedChange = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button">view</button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuCheckboxItem
            checked={false}
            onCheckedChange={onCheckedChange}
          >
            Show Sidebar
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );

    openMenu(screen.getByRole("button", { name: "view" }));
    const item = screen.getByRole("menuitemcheckbox", { name: "Show Sidebar" });
    expect(item.getAttribute("data-state")).toBe("unchecked");

    fireEvent.click(item);
    // the checkbox wrapper forwards only the new checked value
    expect(onCheckedChange).toHaveBeenCalledTimes(1);
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
  });

  it("radio group items reflect and move the selection", () => {
    const onValueChange = vi.fn();
    function RadioHarness() {
      const [position, setPosition] = React.useState("bottom");
      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button">position</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuRadioGroup
              value={position}
              onValueChange={(v) => {
                setPosition(v);
                onValueChange(v);
              }}
            >
              {/* preventDefault keeps the menu open after selection so the
                  re-rendered data-state stays observable */}
              <DropdownMenuRadioItem value="top" onSelect={(e) => e.preventDefault()}>
                Top
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="bottom" onSelect={(e) => e.preventDefault()}>
                Bottom
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    render(<RadioHarness />);

    openMenu(screen.getByRole("button", { name: "position" }));
    const top = screen.getByRole("menuitemradio", { name: "Top" });
    const bottom = screen.getByRole("menuitemradio", { name: "Bottom" });
    expect(top.getAttribute("data-state")).toBe("unchecked");
    expect(bottom.getAttribute("data-state")).toBe("checked");

    fireEvent.click(top);
    expect(onValueChange).toHaveBeenLastCalledWith("top");
    expect(top.getAttribute("data-state")).toBe("checked");
    expect(bottom.getAttribute("data-state")).toBe("unchecked");
  });
});