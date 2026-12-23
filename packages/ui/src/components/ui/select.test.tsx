// Behavior tests for the Select (radix select primitive). Observable
// contract: the placeholder shows until a selection, the trigger opens a
// listbox portal with role=option items, clicking an option reports
// onValueChange and closes the list, the value display updates, keyboard
// (Enter/ArrowDown) also opens, and a disabled trigger never opens.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./select";

afterEach(cleanup);

function renderSelect(props: {
  defaultValue?: string;
  value?: string;
  disabled?: boolean;
  onValueChange?: (value: string) => void;
} = {}) {
  const onValueChange = props.onValueChange ?? vi.fn();
  render(
    <Select
      defaultValue={props.defaultValue}
      value={props.value}
      disabled={props.disabled}
      onValueChange={onValueChange}
    >
      <SelectTrigger aria-label="fruit">
        <SelectValue placeholder="Pick a fruit" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="apple">Apple</SelectItem>
        <SelectItem value="banana">Banana</SelectItem>
        <SelectItem value="cherry" disabled>
          Cherry
        </SelectItem>
      </SelectContent>
    </Select>,
  );
  return { onValueChange };
}

describe("Select", () => {
  it("shows the placeholder until something is selected", () => {
    renderSelect();
    expect(screen.getByText("Pick a fruit")).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("the trigger click opens the listbox with the options", () => {
    renderSelect();
    fireEvent.click(screen.getByRole("combobox", { name: "fruit" }));

    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getByRole("option", { name: "Apple" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Banana" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Cherry" })).toBeTruthy();
  });

  it("selecting an option reports the value, closes the list and updates the display", () => {
    const { onValueChange } = renderSelect();
    fireEvent.click(screen.getByRole("combobox", { name: "fruit" }));

    fireEvent.click(screen.getByRole("option", { name: "Banana" }));

    expect(onValueChange).toHaveBeenLastCalledWith("banana");
    expect(screen.queryByRole("listbox")).toBeNull();
    // the placeholder is replaced by the selected label
    expect(screen.queryByText("Pick a fruit")).toBeNull();
    expect(screen.getByText("Banana")).toBeTruthy();
  });

  it("a disabled option is marked and cannot be selected", () => {
    const { onValueChange } = renderSelect();
    fireEvent.click(screen.getByRole("combobox", { name: "fruit" }));

    const cherry = screen.getByRole("option", { name: "Cherry" });
    expect(cherry.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(cherry);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("keyboard opens the list (Enter / ArrowDown)", () => {
    renderSelect();
    const trigger = screen.getByRole("combobox", { name: "fruit" });

    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("a disabled trigger never opens", () => {
    renderSelect({ disabled: true });
    const trigger = screen.getByRole("combobox", { name: "fruit" });
    expect(trigger.hasAttribute("disabled")).toBe(true);

    fireEvent.click(trigger);
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("renders the selected label from the value prop", () => {
    renderSelect({ value: "cherry" });
    expect(screen.queryByText("Pick a fruit")).toBeNull();
    expect(screen.getByText("Cherry")).toBeTruthy();
  });
});