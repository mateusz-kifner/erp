// Behavior tests for the Switch (radix switch primitive + the cva
// default/color variants). Observable contract: role=switch with
// aria-checked/data-state, click toggles uncontrolled state and reports
// the new boolean through onCheckedChange, controlled state only moves via
// the prop, and the color variant adds the green/red state classes.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Switch } from "./switch";

afterEach(cleanup);

describe("Switch", () => {
  it("starts unchecked and toggles on click", () => {
    const onCheckedChange = vi.fn();
    render(<Switch onCheckedChange={onCheckedChange} aria-label="notifications" />);

    const control = screen.getByRole("switch", { name: "notifications" });
    expect(control.getAttribute("aria-checked")).toBe("false");
    expect(control.getAttribute("data-state")).toBe("unchecked");

    fireEvent.click(control);
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
    expect(control.getAttribute("aria-checked")).toBe("true");
    expect(control.getAttribute("data-state")).toBe("checked");

    fireEvent.click(control);
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
    expect(control.getAttribute("data-state")).toBe("unchecked");
  });

  it("controlled mode only moves through the prop", () => {
    const onCheckedChange = vi.fn();
    render(<Switch checked onCheckedChange={onCheckedChange} aria-label="locked" />);
    const control = screen.getByRole("switch", { name: "locked" });

    fireEvent.click(control);
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
    expect(control.getAttribute("aria-checked")).toBe("true");
  });

  it("disabled blocks interaction", () => {
    const onCheckedChange = vi.fn();
    render(<Switch disabled onCheckedChange={onCheckedChange} aria-label="off" />);
    const control = screen.getByRole("switch", { name: "off" });
    expect(control.hasAttribute("disabled")).toBe(true);

    fireEvent.click(control);
    expect(onCheckedChange).not.toHaveBeenCalled();
  });

  it("the color variant adds the green/red state classes", () => {
    render(<Switch variant="color" defaultChecked aria-label="color" />);
    const control = screen.getByRole("switch", { name: "color" });
    expect(control.className).toContain("data-[state=checked]:bg-green-800");
    expect(control.className).toContain("data-[state=unchecked]:bg-red-800");
  });

  it("the default variant does not carry the color classes", () => {
    render(<Switch aria-label="default" />);
    const control = screen.getByRole("switch", { name: "default" });
    expect(control.className).not.toContain("bg-green-800");
    // base contract still present
    expect(control.className).toContain("data-[state=checked]:bg-primary");
  });
});