// Behavior tests for SimpleTooltip — the legacy CSS-only tooltip.
//
// The verbatim port concatenates several class fragments without spaces:
//   wrapper:  `tooltip${className ?? ""}tooltip-${delay}`
//   bubble:   `...dark:text-stone-200${position}-${align}${classNameTooltip ?? ""}`
// so by default the bubble's class list carries the glued token
// "dark:text-stone-200top-center" and the `.tooltip-text-*` positioning
// rules never match — the documented quirk from the step-2 test page.
// `classNameTooltip` is appended the same way (no space), so it glues onto
// the position token too; tests assert the DOM exactly as it is.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import SimpleTooltip from "./simple-tooltip";

afterEach(cleanup);

function bubble(): HTMLElement {
  return screen.getByText("tip text").closest(".tooltip-text") as HTMLElement;
}

describe("SimpleTooltip", () => {
  it("renders the children and the tooltip text", () => {
    render(
      <SimpleTooltip tooltip="tip text">
        <button type="button">hover me</button>
      </SimpleTooltip>,
    );
    expect(screen.getByRole("button", { name: "hover me" })).toBeTruthy();
    expect(screen.getByText("tip text")).toBeTruthy();
  });

  it("default position/align glue onto the previous token (verbatim quirk)", () => {
    render(
      <SimpleTooltip tooltip="tip text">
        <span>child</span>
      </SimpleTooltip>,
    );
    const b = bubble();
    // no standalone positioning token by default...
    expect(b.classList.contains("tooltip-text-top-center")).toBe(false);
    // ...the position/align are concatenated onto the dark-mode token
    expect(b.classList.contains("dark:text-stone-200top-center")).toBe(true);
  });

  it("classNameTooltip is appended — but glues onto the position token (verbatim quirk)", () => {
    render(
      <SimpleTooltip tooltip="tip text" classNameTooltip="tooltip-text-top-center">
        <span>child</span>
      </SimpleTooltip>,
    );
    const b = bubble();
    // `${position}-${align}${classNameTooltip}` concatenates with no space,
    // so the fed class never becomes a standalone token either: the
    // theme.css `.tooltip-text-top-center` rule still does not match.
    // (Present in the legacy apps/web SimpleTooltip verbatim; the step-2
    // test page's "positions it as designed" note does not hold at DOM
    // level. Reported, not changed.)
    expect(b.classList.contains("tooltip-text-top-center")).toBe(false);
    expect(
      b.classList.contains("dark:text-stone-200top-centertooltip-text-top-center"),
    ).toBe(true);
  });

  it("position/align props still glue (no standalone tokens)", () => {
    render(
      <SimpleTooltip tooltip="tip text" position="bottom" align="end">
        <span>child</span>
      </SimpleTooltip>,
    );
    const b = bubble();
    expect(b.classList.contains("tooltip-text-bottom-end")).toBe(false);
    expect(b.classList.contains("dark:text-stone-200bottom-end")).toBe(true);
  });

  it("wrapper carries the tooltip base + delay classes", () => {
    render(
      <SimpleTooltip tooltip="tip text" delay="delay-0">
        <span>child</span>
      </SimpleTooltip>,
    );
    // the bubble's parent is the wrapper (its own class also contains
    // "tooltip", so closest('[class*=tooltip]') would match the bubble)
    const wrapper = screen.getByText("tip text").parentElement as HTMLElement;
    // `tooltip${className ?? ""}tooltip-${delay}` — with no className the
    // fragments glue into one token; assert the substrings as they are.
    expect(wrapper.className).toContain("tooltiptooltip-delay-0");
  });

  it("className is concatenated into the wrapper (verbatim quirk)", () => {
    render(
      <SimpleTooltip tooltip="tip text" className="extra" delay="delay-1500">
        <span>child</span>
      </SimpleTooltip>,
    );
    const wrapper = screen.getByText("tip text").parentElement as HTMLElement;
    expect(wrapper.className).toContain("tooltipextratooltip-delay-1500");
  });

  it("disabled renders the children only — no wrapper, no bubble", () => {
    render(
      <SimpleTooltip tooltip="tip text" disabled>
        <button type="button">hover me</button>
      </SimpleTooltip>,
    );
    expect(screen.getByRole("button", { name: "hover me" })).toBeTruthy();
    expect(screen.queryByText("tip text")).toBeNull();
  });
});
