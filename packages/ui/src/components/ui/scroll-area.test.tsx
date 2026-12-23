// Behavior tests for the ScrollArea (radix scroll-area behind the shadcn
// wrapper). The observable contract: children render inside the viewport;
// with the default hover-type the scrollbar markup stays out of the DOM
// until the area is hovered AND its content overflows; pointerleave hides
// it again (after scrollHideDelay); type="always" renders the scrollbar
// without interaction; the exported ScrollBar part carries its orientation.
//
// jsdom note: radix reveals hover scrollbars only after measuring overflow
// (offsetHeight vs scrollHeight via a debounced ResizeObserver callback).
// These tests simulate the browser: a capturing ResizeObserver stub fires
// the measurement callback on demand, and the viewport's overflow metrics
// are stubbed. The thumb itself stays unmounted (jsdom reports zero sizes
// for everything, so radix never computes a thumb ratio) — not asserted.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ScrollArea, ScrollBar } from "./scroll-area";

afterEach(cleanup);

/** Installs a capturing ResizeObserver so tests can fire radix's debounced
 * overflow measurement on demand. */
function captureResizeObservers(): { restore: () => void; fire: () => void } {
  const callbacks: ResizeObserverCallback[] = [];
  class CapturingRO {
    constructor(cb: ResizeObserverCallback) {
      callbacks.push(cb);
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  const original = globalThis.ResizeObserver;
  (globalThis as { ResizeObserver: unknown }).ResizeObserver = CapturingRO;
  return {
    restore: () => {
      (globalThis as { ResizeObserver: unknown }).ResizeObserver = original;
    },
    fire: () => {
      for (const cb of callbacks) {
        cb([] as unknown as ResizeObserverEntry[], {} as ResizeObserver);
      }
    },
  };
}

/** Stubs the viewport's overflow metrics so radix measures "content is
 * taller than the viewport". */
function stubViewportOverflow(): void {
  const viewport = document.querySelector(
    '[data-slot="scroll-area-viewport"]',
  ) as HTMLElement;
  Object.defineProperty(viewport, "offsetHeight", {
    value: 100,
    configurable: true,
  });
  Object.defineProperty(viewport, "scrollHeight", {
    value: 1000,
    configurable: true,
  });
}

function bars(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll('[data-slot="scroll-area-scrollbar"]'),
  ) as HTMLElement[];
}

describe("ScrollArea", () => {
  it("renders the children inside the scrollable viewport", () => {
    render(
      <ScrollArea className="h-40">
        <p>scroll content</p>
      </ScrollArea>,
    );
    expect(document.querySelector('[data-slot="scroll-area"]')).toBeTruthy();
    const viewport = document.querySelector(
      '[data-slot="scroll-area-viewport"]',
    );
    expect(viewport).toBeTruthy();
    // radix marks its own viewport node
    expect(viewport?.hasAttribute("data-radix-scroll-area-viewport")).toBe(
      true,
    );
    expect(screen.getByText("scroll content")).toBeTruthy();
    expect(viewport?.contains(screen.getByText("scroll content"))).toBe(true);
  });

  it("hover-type keeps the scrollbar out of the DOM until hovered over overflowing content", async () => {
    const { restore, fire } = captureResizeObservers();
    try {
      render(
        <ScrollArea scrollHideDelay={0} className="h-40">
          <p>scroll content</p>
        </ScrollArea>,
      );
      const root = document.querySelector(
        '[data-slot="scroll-area"]',
      ) as HTMLElement;
      expect(bars()).toHaveLength(0);

      stubViewportOverflow();
      fireEvent.pointerEnter(root);
      // the measurement callback is debounced ~10ms inside radix
      await act(async () => {
        fire();
        await new Promise((resolve) => setTimeout(resolve, 30));
      });

      const vertical = bars();
      expect(vertical).toHaveLength(1);
      expect(vertical[0]?.getAttribute("data-orientation")).toBe("vertical");
      expect(vertical[0]?.getAttribute("data-state")).toBe("visible");

      // leaving hides it again (scrollHideDelay=0 here)
      fireEvent.pointerLeave(root);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
      expect(bars()).toHaveLength(0);
    } finally {
      restore();
    }
  });

  it('type="always" renders the scrollbar without any interaction', () => {
    render(
      <ScrollArea type="always" className="h-40">
        <p>scroll content</p>
      </ScrollArea>,
    );
    const vertical = bars();
    expect(vertical).toHaveLength(1);
    expect(vertical[0]?.getAttribute("data-orientation")).toBe("vertical");
  });

  it("the exported ScrollBar part carries its orientation", () => {
    render(
      <ScrollArea type="always" className="h-40">
        <ScrollBar orientation="horizontal" />
        <p>scroll content</p>
      </ScrollArea>,
    );
    const orientations = bars()
      .map((bar) => bar.getAttribute("data-orientation"))
      .sort();
    // the wrapper's own vertical bar + the horizontal one passed in
    expect(orientations).toEqual(["horizontal", "vertical"]);
  });
});
