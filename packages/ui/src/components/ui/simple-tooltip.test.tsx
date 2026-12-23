// Behavior tests for SimpleTooltip — the legacy CSS-only tooltip.
//
// Class contract (step-3 verification pass fix): every fragment is a
// standalone, space-separated token. The wrapper carries `tooltip` (the
// theme.css hover-reveal scope) plus the caller's `className`; the bubble
// carries `tooltip-text`, the `tooltip-text-{position}-{align}` positioning
// rule, the Tailwind `delay-*` transition-delay (on the bubble, where the
// theme.css transition lives) and the caller's `classNameTooltip`. The
// verbatim legacy port glued all of these into single tokens (e.g.
// `dark:text-stone-200top-center`), so no theme.css rule ever matched and
// the bubble stayed permanently visible; the glue is gone and these tests
// assert the corrected DOM.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import SimpleTooltip from "./simple-tooltip";

afterEach(cleanup);

function bubble(): HTMLElement {
  return screen.getByText("tip text").closest(".tooltip-text") as HTMLElement;
}

function wrapper(): HTMLElement {
  return screen.getByText("tip text").parentElement as HTMLElement;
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

  it("default position/align become standalone positioning tokens", () => {
    render(
      <SimpleTooltip tooltip="tip text">
        <span>child</span>
      </SimpleTooltip>,
    );
    const b = bubble();
    expect(b.classList.contains("tooltip-text")).toBe(true);
    expect(b.classList.contains("tooltip-text-top-center")).toBe(true);
    // no glued leftovers from the verbatim legacy concatenation
    expect(b.classList.contains("dark:text-stone-200top-center")).toBe(false);
    expect(b.classList.contains("tooltip-text-")).toBe(false);
  });

  it("classNameTooltip is appended as a standalone token", () => {
    render(
      <SimpleTooltip tooltip="tip text" classNameTooltip="tooltip-text-left">
        <span>child</span>
      </SimpleTooltip>,
    );
    const b = bubble();
    expect(b.classList.contains("tooltip-text-left")).toBe(true);
    expect(b.classList.contains("tooltip-text-top-center")).toBe(true);
  });

  it("position/align props produce their positioning tokens", () => {
    render(
      <SimpleTooltip tooltip="tip text" position="bottom" align="end">
        <span>child</span>
      </SimpleTooltip>,
    );
    const b = bubble();
    expect(b.classList.contains("tooltip-text-bottom-end")).toBe(true);
  });

  it("the delay token rides the bubble, where the theme.css transition lives", () => {
    render(
      <SimpleTooltip tooltip="tip text" delay="delay-0">
        <span>child</span>
      </SimpleTooltip>,
    );
    expect(bubble().classList.contains("delay-0")).toBe(true);
  });

  it("the wrapper carries the tooltip scope plus the caller className", () => {
    render(
      <SimpleTooltip tooltip="tip text" className="extra" delay="delay-1500">
        <span>child</span>
      </SimpleTooltip>,
    );
    const w = wrapper();
    expect(w.classList.contains("tooltip")).toBe(true);
    expect(w.classList.contains("extra")).toBe(true);
    // no glued leftovers on the wrapper either
    expect(w.classList.contains("tooltipextratooltip-delay-1500")).toBe(false);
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