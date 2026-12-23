// Behavior tests for the ToggleGroup (radix toggle-group primitive). Two
// observable modes: type="single" renders a radiogroup whose items are
// role=radio (one selection, onValueChange gets the value); type="multiple"
// renders a toolbar whose items are aria-pressed toggles (onValueChange
// gets the array of pressed values).

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToggleGroup, ToggleGroupItem } from "./toggle-group";

afterEach(cleanup);

describe("ToggleGroup type=single", () => {
  it("renders a radiogroup with radio items", () => {
    render(
      <ToggleGroup type="single" aria-label="align">
        <ToggleGroupItem value="left">Left</ToggleGroupItem>
        <ToggleGroupItem value="center">Center</ToggleGroupItem>
      </ToggleGroup>,
    );
    expect(screen.getByRole("radiogroup", { name: "align" })).toBeTruthy();
    expect(screen.getAllByRole("radio").length).toBe(2);
  });

  it("selecting an item reports the value and moves aria-checked", () => {
    const onValueChange = vi.fn();
    render(
      <ToggleGroup type="single" defaultValue="left" onValueChange={onValueChange} aria-label="align">
        <ToggleGroupItem value="left">Left</ToggleGroupItem>
        <ToggleGroupItem value="center">Center</ToggleGroupItem>
      </ToggleGroup>,
    );

    const center = screen.getByRole("radio", { name: "Center" });
    expect(center.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(center);
    expect(onValueChange).toHaveBeenLastCalledWith("center");
    expect(center.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByRole("radio", { name: "Left" }).getAttribute("aria-checked"),
    ).toBe("false");
  });
});

describe("ToggleGroup type=multiple", () => {
  it("renders a toolbar with aria-pressed toggle items", () => {
    render(
      <ToggleGroup type="multiple" aria-label="format">
        <ToggleGroupItem value="bold">Bold</ToggleGroupItem>
        <ToggleGroupItem value="italic">Italic</ToggleGroupItem>
      </ToggleGroup>,
    );
    expect(screen.getByRole("toolbar", { name: "format" })).toBeTruthy();
    const bold = screen.getByRole("button", { name: "Bold" });
    expect(bold.getAttribute("aria-pressed")).toBe("false");
  });

  it("toggling items reports the array of pressed values", () => {
    const onValueChange = vi.fn();
    render(
      <ToggleGroup type="multiple" onValueChange={onValueChange} aria-label="format">
        <ToggleGroupItem value="bold">Bold</ToggleGroupItem>
        <ToggleGroupItem value="italic">Italic</ToggleGroupItem>
      </ToggleGroup>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(onValueChange).toHaveBeenLastCalledWith(["bold"]);
    expect(
      screen.getByRole("button", { name: "Bold" }).getAttribute("aria-pressed"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Italic" }));
    expect(onValueChange).toHaveBeenLastCalledWith(["bold", "italic"]);

    // unpressing bold leaves only italic
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(onValueChange).toHaveBeenLastCalledWith(["italic"]);
  });
});

describe("ToggleGroup roving focus (type=single)", () => {
  it("arrow keys move focus between items WITHOUT changing the selection", async () => {
    const onValueChange = vi.fn();
    render(
      <ToggleGroup type="single" defaultValue="left" onValueChange={onValueChange} aria-label="align">
        <ToggleGroupItem value="left">Left</ToggleGroupItem>
        <ToggleGroupItem value="center">Center</ToggleGroupItem>
      </ToggleGroup>,
    );

    const left = screen.getByRole("radio", { name: "Left" });
    left.focus();

    fireEvent.keyDown(left, { key: "ArrowRight" });
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("radio", { name: "Center" }),
      ),
    );

    // focus moved, selection did not — activation stays a click/Space affordance
    expect(onValueChange).not.toHaveBeenCalled();
    expect(left.getAttribute("aria-checked")).toBe("true");
    expect(
      screen.getByRole("radio", { name: "Center" }).getAttribute("aria-checked"),
    ).toBe("false");
  });
});