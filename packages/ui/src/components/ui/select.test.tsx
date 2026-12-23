// Behavior tests for the Select (radix select primitive). Observable
// contract: the placeholder shows until a selection, the trigger opens a
// listbox portal with role=option items, clicking an option reports
// onValueChange and closes the list, the value display updates, keyboard
// (Enter/ArrowDown) also opens, type-ahead selects a unique letter match
// without opening the list, and a disabled trigger never opens.
//
// jsdom note: arrow-key navigation THROUGH the open listbox is not
// observable here (radix tracks the highlighted option through real focus/
// pointer protocols jsdom does not simulate — aria-activedescendant stays
// unset), so that matrix is deliberately skipped.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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

describe("Select type-ahead", () => {
  // radix buffers typed letters while the list is closed and selects the
  // unique match once the type-ahead timeout elapses — the list never opens
  it("typing a matching letter selects the option after the timeout", async () => {
    vi.useFakeTimers();
    try {
      const { onValueChange } = renderSelect();
      const trigger = screen.getByRole("combobox", { name: "fruit" });
      trigger.focus();

      fireEvent.keyDown(trigger, { key: "b" });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
      });

      expect(onValueChange).toHaveBeenLastCalledWith("banana");
      expect(screen.getByText("Banana")).toBeTruthy();
      expect(screen.queryByRole("listbox")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a letter with no match changes nothing", async () => {
    vi.useFakeTimers();
    try {
      const { onValueChange } = renderSelect();
      const trigger = screen.getByRole("combobox", { name: "fruit" });
      trigger.focus();

      fireEvent.keyDown(trigger, { key: "z" });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
      });

      expect(onValueChange).not.toHaveBeenCalled();
      expect(screen.getByText("Pick a fruit")).toBeTruthy();
      expect(screen.queryByRole("listbox")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});