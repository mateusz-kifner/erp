// Behavior tests for the Menubar (radix menubar primitive 1.3.x). The
// observable contract: role=menubar with menu triggers, keyboard open
// (Enter/Space/ArrowDown — same pointerdown protocol as the dropdown),
// item selection reporting + closing, ArrowRight moving between open
// menus, and Escape dismissing.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarTrigger,
} from "./menubar";

afterEach(cleanup);

function renderMenubar(props: { onSelect?: (label: string) => void } = {}) {
  const onSelect = props.onSelect ?? vi.fn();
  render(
    <Menubar>
      <MenubarMenu>
        <MenubarTrigger>File</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => onSelect("New File")}>
            New File
            <MenubarShortcut>⌘N</MenubarShortcut>
          </MenubarItem>
          <MenubarItem disabled>Open</MenubarItem>
          <MenubarSeparator />
          <MenubarItem onSelect={() => onSelect("Save")}>Save</MenubarItem>
        </MenubarContent>
      </MenubarMenu>
      <MenubarMenu>
        <MenubarTrigger>Edit</MenubarTrigger>
        <MenubarContent>
          <MenubarItem onSelect={() => onSelect("Undo")}>Undo</MenubarItem>
        </MenubarContent>
      </MenubarMenu>
    </Menubar>,
  );
  return { onSelect };
}

describe("Menubar", () => {
  it("renders the menubar with its triggers", () => {
    renderMenubar();
    expect(screen.getByRole("menubar")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "File" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeTruthy();
  });

  it("the trigger keyboard-opens a menu with items and shortcut", () => {
    renderMenubar();
    expect(screen.queryByText("New File")).toBeNull();

    fireEvent.keyDown(screen.getByRole("menuitem", { name: "File" }), {
      key: "Enter",
    });

    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: /New File/ })).toBeTruthy();
    expect(screen.getByText("⌘N")).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Save" })).toBeTruthy();
  });

  it("selecting an item reports and closes the menu", () => {
    const { onSelect } = renderMenubar();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "File" }), {
      key: "Enter",
    });

    fireEvent.click(screen.getByRole("menuitem", { name: /Save/ }));

    expect(onSelect).toHaveBeenCalledWith("Save");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a disabled item is marked and ignores selection", () => {
    const { onSelect } = renderMenubar();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "File" }), {
      key: "Enter",
    });

    const open = screen.getByRole("menuitem", { name: "Open" });
    expect(open.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(open);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("ArrowRight moves from the open File menu to Edit", async () => {
    renderMenubar();
    const file = screen.getByRole("menuitem", { name: "File" });
    fireEvent.keyDown(file, { key: "Enter" });
    expect(screen.getByRole("menu")).toBeTruthy();

    fireEvent.keyDown(screen.getByRole("menu"), { key: "ArrowRight" });

    await waitFor(() => expect(screen.getByText("Undo")).toBeTruthy());
    expect(screen.queryByText("New File")).toBeNull();
  });

  it("Escape closes the open menu", () => {
    renderMenubar();
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "File" }), {
      key: "Enter",
    });

    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });
});