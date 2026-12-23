// Behavior tests for the Slider (radix slider primitive). Observable
// contract: role=slider thumbs carrying aria-valuemin/max/now/text,
// keyboard interaction (arrows step, Home/End jump to the bounds) updating
// the value and reporting through onValueChange/onValueCommit, range
// mode rendering one thumb per value, and disabled blocking input.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Slider } from "./slider";

afterEach(cleanup);

describe("Slider", () => {
  it("renders a thumb per value with the right aria contract", () => {
    render(<Slider defaultValue={[25, 75]} min={0} max={100} />);

    const thumbs = screen.getAllByRole("slider");
    expect(thumbs.length).toBe(2);
    expect(thumbs[0]?.getAttribute("aria-valuenow")).toBe("25");
    expect(thumbs[1]?.getAttribute("aria-valuenow")).toBe("75");
    expect(thumbs[0]?.getAttribute("aria-valuemin")).toBe("0");
    expect(thumbs[0]?.getAttribute("aria-valuemax")).toBe("100");
    expect(document.querySelector('[data-slot="slider-track"]')).toBeTruthy();
    expect(document.querySelector('[data-slot="slider-range"]')).toBeTruthy();
  });

  it("defaults to the [min, max] range — but radix only shows the first thumb", () => {
    // Our wrapper renders one thumb per _values entry ([min, max] when
    // neither value nor defaultValue is given), but radix's slider has no
    // internal values to back them: the second thumb renders display:none
    // and drops out of the a11y tree. Asserted as-is (verbatim port;
    // reported) — real usages always pass value/defaultValue.
    render(<Slider min={10} max={20} />);

    const thumbs = document.querySelectorAll('[data-slot="slider-thumb"]');
    expect(thumbs.length).toBe(2);
    expect((thumbs[1] as HTMLElement).style.display).toBe("none");

    // the one visible thumb sits at min and carries the aria contract
    const visible = screen.getByRole("slider");
    expect(visible.getAttribute("aria-valuenow")).toBe("10");
    expect(visible.getAttribute("aria-valuemin")).toBe("10");
    expect(visible.getAttribute("aria-valuemax")).toBe("20");
  });

  it("arrow keys step the value and commit it", () => {
    const onValueChange = vi.fn();
    const onValueCommit = vi.fn();
    render(
      <Slider
        defaultValue={[50]}
        min={0}
        max={100}
        onValueChange={onValueChange}
        onValueCommit={onValueCommit}
      />,
    );
    const thumb = screen.getByRole("slider");

    fireEvent.keyDown(thumb, { key: "ArrowRight" });
    expect(onValueChange).toHaveBeenLastCalledWith([51]);
    expect(onValueCommit).toHaveBeenLastCalledWith([51]);
    expect(thumb.getAttribute("aria-valuenow")).toBe("51");

    fireEvent.keyDown(thumb, { key: "ArrowLeft" });
    expect(onValueChange).toHaveBeenLastCalledWith([50]);
  });

  it("Home/End jump to the bounds", () => {
    const onValueChange = vi.fn();
    render(
      <Slider
        defaultValue={[50]}
        min={0}
        max={100}
        onValueChange={onValueChange}
      />,
    );
    const thumb = screen.getByRole("slider");

    fireEvent.keyDown(thumb, { key: "Home" });
    expect(onValueChange).toHaveBeenLastCalledWith([0]);
    expect(thumb.getAttribute("aria-valuenow")).toBe("0");

    fireEvent.keyDown(thumb, { key: "End" });
    expect(onValueChange).toHaveBeenLastCalledWith([100]);
    expect(thumb.getAttribute("aria-valuenow")).toBe("100");
  });

  it("the step prop scales the arrow increments", () => {
    const onValueChange = vi.fn();
    render(
      <Slider
        defaultValue={[0]}
        min={0}
        max={100}
        step={10}
        onValueChange={onValueChange}
      />,
    );
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
    expect(onValueChange).toHaveBeenLastCalledWith([10]);
  });

  it("disabled blocks keyboard input", () => {
    const onValueChange = vi.fn();
    render(
      <Slider
        defaultValue={[50]}
        disabled
        onValueChange={onValueChange}
      />,
    );
    const thumb = screen.getByRole("slider");
    expect(thumb.getAttribute("data-disabled")).toBe("");

    fireEvent.keyDown(thumb, { key: "ArrowRight" });
    expect(onValueChange).not.toHaveBeenCalled();
    expect(thumb.getAttribute("aria-valuenow")).toBe("50");
  });
});