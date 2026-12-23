// Behavior tests for the ColorPicker's state hook (use-color.tsx).
//
// useColor owns the color state of the picker: it normalises through
// tinycolor2, notifies onChange on every *valid* mutation and rejects
// invalid ones. Everything asserted here is what a consumer of the hook
// observes (return values + onChange calls), not internal state shape.

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import useColor from "./use-color";

describe("useColor", () => {
  it("exposes the initial color as HSV and derived readouts", () => {
    const { result } = renderHook(() => useColor({ h: 0, s: 1, v: 1, a: 1 }));

    // pure red
    expect(result.current.getHSV()).toMatchObject({ h: 0, s: 1, v: 1 });
    expect(result.current.getRGBA()).toMatchObject({ r: 255, g: 0, b: 0, a: 1 });
    expect(result.current.getRGBAString()).toBe("rgb(255, 0, 0)");
    expect(result.current.getHex8()).toBe("#ff0000ff");
    // tinycolor2 prints hue in degrees without a unit suffix, s/v as %
    expect(result.current.getHSVString()).toBe("hsv(0, 100%, 100%)");
  });

  it("defaults to black when no color is given", () => {
    const { result } = renderHook(() => useColor());
    expect(result.current.getHex8()).toBe("#000000ff");
  });

  it("setHSV notifies onChange and updates the readouts", () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useColor({ h: 0, s: 1, v: 1, a: 1 }, onChange));

    act(() => {
      result.current.setHSV({ h: 1 / 3, s: 1, v: 1, a: 1 });
    });

    // green in ratio-hsv
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({ h: 1 / 3, s: 1, v: 1, a: 1 });
    expect(result.current.getHSV()).toMatchObject({ h: 1 / 3, s: 1, v: 1 });
    expect(result.current.getRGBA()).toMatchObject({ r: 0, g: 255, b: 0 });
    expect(result.current.setHSV({ h: 0, s: 0, v: 0, a: 1 })).toBe(true);
  });

  it("setRGB converts to HSV before notifying", () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useColor(undefined, onChange));

    act(() => {
      // pure blue via RGB ratio
      result.current.setRGB({ r: 0, g: 0, b: 1, a: 1 });
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    // setRGB notifies with tinycolor2's toHsv() output: hue in DEGREES
    // (0-360) while s/v/a stay ratios — unlike setHSV, which passes the
    // caller's value through verbatim (app convention: ratio hue). The
    // readouts stay correct because fromRatio accepts both hue scales.
    // (Latent ported-hook quirk; no consumer in the app calls setRGB.)
    const notified = onChange.mock.calls[0]?.[0] as { h: number; s: number; v: number; a: number };
    expect(notified).toMatchObject({ h: 240, s: 1, v: 1, a: 1 });
    expect(result.current.getRGBA()).toMatchObject({ r: 0, g: 0, b: 255 });
  });

  it("setHex parses hex colors and notifies with HSV", () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useColor(undefined, onChange));

    act(() => {
      expect(result.current.setHex("#00ff00")).toBe(true);
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    // same toHsv() degrees-hue contract as setRGB
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({ h: 120, s: 1, v: 1, a: 1 });
    expect(result.current.getHex8()).toBe("#00ff00ff");
    expect(result.current.getRGBA()).toMatchObject({ r: 0, g: 255, b: 0, a: 1 });
  });

  it("rejects invalid colors: returns false and never notifies", () => {
    const onChange = vi.fn();
    const { result } = renderHook(() => useColor({ h: 0, s: 1, v: 1, a: 1 }, onChange));

    act(() => {
      expect(result.current.setHex("not-a-color")).toBe(false);
    });

    expect(onChange).not.toHaveBeenCalled();
    // state untouched
    expect(result.current.getHex8()).toBe("#ff0000ff");
  });

  it("works without an onChange (state-only usage)", () => {
    const { result } = renderHook(() => useColor({ h: 0, s: 0, v: 0, a: 1 }));
    act(() => {
      result.current.setHex("#123456");
    });
    expect(result.current.getHex8()).toBe("#123456ff");
  });
});
