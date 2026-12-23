// Behavior tests for the Command kit (cmdk). Observable contract: typing
// in the input filters the item list (non-matching items leave the DOM),
// selecting an item reports its value through onSelect, the empty state
// appears when nothing matches, and CommandDialog embeds the palette in
// the Dialog primitive.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "./command";

afterEach(cleanup);

const FRUITS = [
  { value: "apple", label: "Apple" },
  { value: "banana", label: "Banana" },
  { value: "cherry", label: "Cherry" },
];

function renderCommand(props: { onSelect?: (value: string) => void } = {}) {
  const onSelect = props.onSelect ?? vi.fn();
  render(
    <Command>
      <CommandInput placeholder="Search fruits" />
      <CommandList>
        <CommandEmpty>No fruits found.</CommandEmpty>
        <CommandGroup heading="Fruits">
          {FRUITS.map((fruit) => (
            <CommandItem
              key={fruit.value}
              value={fruit.value}
              onSelect={onSelect}
            >
              {fruit.label}
              <CommandShortcut>⌘{fruit.value[0]?.toUpperCase()}</CommandShortcut>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Other">
          <CommandItem value="grape">Grape</CommandItem>
        </CommandGroup>
      </CommandList>
    </Command>,
  );
  return { onSelect };
}

function typeSearch(value: string) {
  fireEvent.change(screen.getByPlaceholderText("Search fruits"), {
    target: { value },
  });
}

describe("Command", () => {
  it("renders all items grouped, with empty state hidden", () => {
    renderCommand();
    expect(screen.getByRole("option", { name: /Apple/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Banana/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Grape/ })).toBeTruthy();
    expect(screen.getByText("Fruits")).toBeTruthy();
    expect(screen.getByText("Other")).toBeTruthy();
    expect(screen.queryByText("No fruits found.")).toBeNull();
  });

  it("typing filters the list — non-matching items leave the DOM", () => {
    renderCommand();

    typeSearch("ban");
    expect(screen.getByRole("option", { name: /Banana/ })).toBeTruthy();
    expect(screen.queryByRole("option", { name: /Apple/ })).toBeNull();
    expect(screen.queryByRole("option", { name: /Cherry/ })).toBeNull();
    expect(screen.queryByRole("option", { name: /Grape/ })).toBeNull();
    // cmdk keeps group headings mounted even when their items are all
    // filtered out (the "Other" heading survives its items)
    expect(screen.getByText("Other")).toBeTruthy();
  });

  it("shows the empty state when nothing matches", () => {
    renderCommand();

    typeSearch("zzz");
    expect(screen.getByText("No fruits found.")).toBeTruthy();
    expect(screen.queryAllByRole("option").length).toBe(0);
  });

  it("selecting an item reports its value through onSelect", () => {
    const { onSelect } = renderCommand();

    fireEvent.click(screen.getByRole("option", { name: /Cherry/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    // cmdk forwards just the value on this path (no event object)
    expect(onSelect).toHaveBeenCalledWith("cherry");
  });

  it("clearing the search restores the full list", () => {
    renderCommand();

    typeSearch("che");
    expect(screen.queryByRole("option", { name: /Apple/ })).toBeNull();

    typeSearch("");
    expect(screen.getByRole("option", { name: /Apple/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Grape/ })).toBeTruthy();
  });
});

describe("CommandDialog", () => {
  it("embeds the command palette inside a dialog", () => {
    render(
      <CommandDialog open>
        <CommandInput placeholder="Type a command" />
        <CommandList>
          <CommandEmpty>Nothing.</CommandEmpty>
          <CommandGroup>
            <CommandItem value="calendar">Calendar</CommandItem>
            <CommandItem value="settings">Settings</CommandItem>
          </CommandGroup>
        </CommandList>
      </CommandDialog>,
    );

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("option", { name: /Calendar/ })).toBeTruthy();
    expect(screen.getByRole("option", { name: /Settings/ })).toBeTruthy();
  });
});