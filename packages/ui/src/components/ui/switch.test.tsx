// Test-purge (2026-12-26): the three Radix-switch behavior tests (uncontrolled
// toggle, controlled mode, disabled) were removed as framework-testing —
// switch.tsx's local logic is the cva color/default variant split, which the
// two tests below pin (the color variant is used by app pages).

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Switch } from "./switch";

afterEach(cleanup);

describe("Switch", () => {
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