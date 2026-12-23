// Behavior tests for the RadioGroup (radix radio-group primitive).
// Observable contract: role=radiogroup with role=radio items, click moves
// the selection and reports through onValueChange, arrow keys move the
// selection too, disabled items are marked and skipped, and controlled
// value only moves through the prop.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RadioGroup, RadioGroupItem } from "./radio-group";

afterEach(cleanup);

function renderRadioGroup(props: {
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
} = {}) {
  const onValueChange = props.onValueChange ?? vi.fn();
  render(
    <RadioGroup
      defaultValue={props.defaultValue}
      value={props.value}
      onValueChange={onValueChange}
      aria-label="plan"
    >
      <RadioGroupItem value="free" aria-label="Free" />
      <RadioGroupItem value="pro" aria-label="Pro" />
      <RadioGroupItem value="team" aria-label="Team" disabled />
    </RadioGroup>,
  );
  return { onValueChange };
}

describe("RadioGroup", () => {
  it("renders radio items inside a radiogroup", () => {
    renderRadioGroup();
    expect(screen.getByRole("radiogroup", { name: "plan" })).toBeTruthy();
    expect(screen.getAllByRole("radio").length).toBe(3);
  });

  it("clicking an item selects it and reports the value", () => {
    const { onValueChange } = renderRadioGroup({ defaultValue: "free" });

    const pro = screen.getByRole("radio", { name: "Pro" });
    expect(pro.getAttribute("data-state")).toBe("unchecked");

    fireEvent.click(pro);
    expect(onValueChange).toHaveBeenLastCalledWith("pro");
    expect(pro.getAttribute("data-state")).toBe("checked");
    expect(
      screen.getByRole("radio", { name: "Free" }).getAttribute("data-state"),
    ).toBe("unchecked");
  });

  it("arrow keys move the selection across enabled items", async () => {
    const { onValueChange } = renderRadioGroup({ defaultValue: "free" });
    const free = screen.getByRole("radio", { name: "Free" });

    // radix's roving-focus protocol: the arrow keydown moves focus to the
    // next item (deferred), whose onFocus then clicks it — the selection
    // lands asynchronously
    fireEvent.keyDown(free, { key: "ArrowDown" });

    await waitFor(() =>
      expect(onValueChange).toHaveBeenLastCalledWith("pro"),
    );
    expect(
      screen.getByRole("radio", { name: "Pro" }).getAttribute("data-state"),
    ).toBe("checked");
  });

  it("disabled items are marked and cannot be selected", () => {
    const { onValueChange } = renderRadioGroup({ defaultValue: "free" });
    const team = screen.getByRole("radio", { name: "Team" });
    // radix marks disabled radio items natively (no aria-disabled on items)
    expect((team as HTMLButtonElement).disabled).toBe(true);
    expect(team.getAttribute("data-disabled")).toBe("");

    fireEvent.click(team);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(team.getAttribute("data-state")).toBe("unchecked");
  });

  it("controlled value ignores clicks unless the prop changes", () => {
    const { onValueChange } = renderRadioGroup({
      value: "free",
      onValueChange: undefined,
    });
    const pro = screen.getByRole("radio", { name: "Pro" });

    fireEvent.click(pro);
    expect(onValueChange).toHaveBeenCalledTimes(1);
    // selection never moved — the prop is pinned
    expect(pro.getAttribute("data-state")).toBe("unchecked");
    expect(
      screen.getByRole("radio", { name: "Free" }).getAttribute("data-state"),
    ).toBe("checked");
  });

  it("Home/End move focus to the first/last enabled item WITHOUT changing the selection", async () => {
    const { onValueChange } = renderRadioGroup({ defaultValue: "free" });
    const free = screen.getByRole("radio", { name: "Free" });
    free.focus();

    // End jumps to the last ENABLED item (Team is disabled in this fixture)
    fireEvent.keyDown(free, { key: "End" });
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("radio", { name: "Pro" }),
      ),
    );
    // focus-only movement — unlike ArrowDown, Home/End do not select
    expect(onValueChange).not.toHaveBeenCalled();
    expect(free.getAttribute("data-state")).toBe("checked");

    fireEvent.keyDown(document.activeElement as Element, { key: "Home" });
    await waitFor(() => expect(document.activeElement).toBe(free));
    expect(onValueChange).not.toHaveBeenCalled();
  });
});