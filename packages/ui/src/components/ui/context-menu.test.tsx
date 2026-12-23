// Behavior tests for the ContextMenu (radix context-menu primitive). The
// observable contract: a contextMenu event on the trigger opens the menu
// (a plain click does not), items select through onSelect and close the
// menu, and Escape dismisses.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "./context-menu";

afterEach(cleanup);

function renderContextMenu() {
  const onSelect = vi.fn();
  render(
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button type="button">right-click target</button>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={onSelect}>
          Cut
          <ContextMenuShortcut>⌘X</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={onSelect}>Paste</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>,
  );
  return { onSelect };
}

describe("ContextMenu", () => {
  it("opens on a contextMenu event, not on a plain click", () => {
    renderContextMenu();

    fireEvent.click(screen.getByRole("button", { name: "right-click target" }));
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.contextMenu(
      screen.getByRole("button", { name: "right-click target" }),
    );
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /Cut/ })).toBeTruthy();
    expect(screen.getByText("⌘X")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Paste" })).toBeTruthy();
  });

  it("selecting an item reports onSelect and closes the menu", () => {
    const { onSelect } = renderContextMenu();
    fireEvent.contextMenu(
      screen.getByRole("button", { name: "right-click target" }),
    );

    fireEvent.click(screen.getByRole("menuitem", { name: /Cut/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes on Escape", () => {
    renderContextMenu();
    fireEvent.contextMenu(
      screen.getByRole("button", { name: "right-click target" }),
    );

    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});