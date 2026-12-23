// Behavior tests for the Toggle (radix toggle primitive) — the pressed
// button. Observable contract: aria-pressed/data-state track the pressed
// state, click toggles and reports through onPressedChange, and disabled
// blocks it.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Toggle } from "./toggle";

afterEach(cleanup);

describe("Toggle", () => {
  it("starts unpressed and toggles pressed on click", () => {
    const onPressedChange = vi.fn();
    render(<Toggle onPressedChange={onPressedChange}>Bold</Toggle>);

    const toggle = screen.getByRole("button", { name: "Bold" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(toggle.getAttribute("data-state")).toBe("off");

    fireEvent.click(toggle);
    expect(onPressedChange).toHaveBeenLastCalledWith(true);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(toggle.getAttribute("data-state")).toBe("on");

    fireEvent.click(toggle);
    expect(onPressedChange).toHaveBeenLastCalledWith(false);
    expect(toggle.getAttribute("data-state")).toBe("off");
  });

  it("the on-state adds the accent classes", () => {
    render(<Toggle defaultPressed>Italic</Toggle>);
    const toggle = screen.getByRole("button", { name: "Italic" });
    // data-[state=on]:bg-accent is part of the base contract
    expect(toggle.className).toContain("data-[state=on]:bg-accent");
  });

  it("the outline variant adds the border classes", () => {
    render(<Toggle variant="outline" size="sm">Underline</Toggle>);
    const toggle = screen.getByRole("button", { name: "Underline" });
    expect(toggle.className).toContain("border");
    expect(toggle.className).toContain("h-8"); // sm size
  });

  it("disabled blocks interaction", () => {
    const onPressedChange = vi.fn();
    render(
      <Toggle disabled onPressedChange={onPressedChange}>
        Locked
      </Toggle>,
    );
    const toggle = screen.getByRole("button", { name: "Locked" });
    expect(toggle.hasAttribute("disabled")).toBe(true);

    fireEvent.click(toggle);
    expect(onPressedChange).not.toHaveBeenCalled();
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
  });
});