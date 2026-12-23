// Behavior tests for the useColorScheme hook (mantine useLocalStorage +
// the data-color-scheme attribute that theme.css keys its variants off).
// The observable contract: the hook reads/writes the persisted "color-scheme"
// entry (JSON-encoded), setColorScheme both flips the returned value and
// stamps <html data-color-scheme>, mounting alone never stamps the
// attribute, and the choice survives a remount.

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import useColorScheme, {
  colorSchemes,
} from "./use-color-scheme";

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.removeAttribute("data-color-scheme");
});

describe("useColorScheme", () => {
  it("defaults to \"default\" and never stamps the attribute on mount", () => {
    const { result } = renderHook(() => useColorScheme());
    expect(result.current.colorScheme).toBe("default");
    expect(document.documentElement.hasAttribute("data-color-scheme")).toBe(
      false,
    );
  });

  it("honours a custom default", () => {
    const { result } = renderHook(() => useColorScheme("blue"));
    expect(result.current.colorScheme).toBe("blue");
  });

  it("setColorScheme flips the value, stamps <html> and persists (JSON)", () => {
    const { result } = renderHook(() => useColorScheme());

    act(() => {
      result.current.setColorScheme("red");
    });

    expect(result.current.colorScheme).toBe("red");
    expect(document.documentElement.getAttribute("data-color-scheme")).toBe(
      "red",
    );
    // mantine's useLocalStorage stores JSON — quoted string
    expect(localStorage.getItem("color-scheme")).toBe('"red"');
  });

  it("the choice survives a remount (persisted)", () => {
    const first = renderHook(() => useColorScheme());
    act(() => {
      first.result.current.setColorScheme("violet");
    });
    first.unmount();

    const second = renderHook(() => useColorScheme());
    expect(second.result.current.colorScheme).toBe("violet");
  });

  it("exports the full scheme list the theme ships", () => {
    expect(colorSchemes).toEqual([
      "default",
      "stone",
      "red",
      "pink",
      "orange",
      "green",
      "blue",
      "yellow",
      "violet",
    ]);
  });
});
