// Behavior tests for ColorSwatches — the ColorPicker's palette grid.
//
// Uses a small controlled fixture (the real colors.json is 400+ swatches;
// the fixture keeps assertions fast and lets us exercise the "_" hidden-
// group rule). Covers: group labels render (except "_"-prefixed), swatch
// clicks report their hex, the per-color tooltips, and the note toggle
// that disables tooltips and persists the choice to localStorage.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ColorSwatches from "./color-swatches";

const COLORS = {
  "Group A": { Alpha: "#ff0000", Beta: "#00ff00" },
  _hidden: { Gamma: "#0000ff" },
} as unknown as Parameters<typeof ColorSwatches>[0]["colors"];

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
});

function swatches(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(".h-6.w-6.rounded"));
}

/** Swatch at index i, asserting it exists (noUncheckedIndexedAccess-safe). */
function swatchAt(i: number): HTMLElement {
  const el = swatches()[i];
  expect(el, `swatch #${i} should exist`).toBeTruthy();
  return el as HTMLElement;
}

describe("ColorSwatches", () => {
  it("renders a labelled grid; '_' groups stay unlabelled", () => {
    render(<ColorSwatches colors={COLORS} className="" />);
    expect(screen.getByText("Group A")).toBeTruthy();
    expect(screen.queryByText("_hidden")).toBeNull();
    // all three swatches render regardless of the group key
    expect(swatches().length).toBe(3);
  });

  it("clicking a swatch reports its hex through onClick", () => {
    const onClick = vi.fn();
    render(<ColorSwatches colors={COLORS} onClick={onClick} className="" />);

    // Beta is the second swatch of Group A
    fireEvent.click(swatchAt(1));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledWith("#00ff00");

    // the "_" group's swatch works too
    fireEvent.click(swatchAt(2));
    expect(onClick).toHaveBeenLastCalledWith("#0000ff");
  });

  it("shows a tooltip with the color name per swatch", () => {
    render(<ColorSwatches colors={COLORS} className="" />);
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Beta")).toBeTruthy();
    expect(screen.getByText("Gamma")).toBeTruthy();
  });

  it("note toggle disables the tooltips and persists to localStorage", () => {
    render(<ColorSwatches colors={COLORS} className="" />);
    const toggle = screen.getAllByRole("button")[0] as HTMLElement;
    expect(toggle).toBeTruthy();

    // default: tooltips on, nothing persisted yet
    expect(localStorage.getItem("disableColorTooltip")).toBeNull();
    expect(screen.getByText("Alpha")).toBeTruthy();

    fireEvent.click(toggle); // disable
    expect(localStorage.getItem("disableColorTooltip")).toBe("1");
    expect(screen.queryByText("Alpha")).toBeNull(); // tooltip gone, swatch stays
    expect(swatches().length).toBe(3);

    fireEvent.click(toggle); // re-enable
    expect(localStorage.getItem("disableColorTooltip")).toBe("0");
    expect(screen.getByText("Alpha")).toBeTruthy();
  });

  it("reads the persisted preference on mount", () => {
    localStorage.setItem("disableColorTooltip", "1");
    render(<ColorSwatches colors={COLORS} className="" />);
    // tooltips start disabled
    expect(screen.queryByText("Alpha")).toBeNull();
    expect(swatches().length).toBe(3);
  });
});
