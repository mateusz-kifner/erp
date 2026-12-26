// Test-purge (2026-12-26): the four Radix-slider keyboard tests (arrows,
// Home/End, step scaling, disabled) were removed as framework-testing. The
// two tests below pin OUR local logic: the wrapper renders one thumb per
// `_values` entry — including the verbatim-port quirk that a defaulted
// [min, max] range leaves the second thumb display:none (radix has no
// internal values to back it).

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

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
});