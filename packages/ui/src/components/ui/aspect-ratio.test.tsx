// Behavior tests for the AspectRatio (radix aspect-ratio): the wrapper
// reserves the vertical space via the padding-bottom trick keyed off the
// ratio, and consumer content renders inside the absolutely-positioned
// inner node (which carries the shadcn data-slot).

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AspectRatio } from "./aspect-ratio";

afterEach(cleanup);

describe("AspectRatio", () => {
  it("defaults to a 1:1 wrapper (100% padding-bottom)", () => {
    render(
      <AspectRatio data-testid="ar">
        <img alt="placeholder" />
      </AspectRatio>,
    );
    const inner = screen.getByTestId("ar");
    expect(inner.getAttribute("data-slot")).toBe("aspect-ratio");
    // radix wraps it in the measured padding-bottom node
    const wrapper = inner.parentElement as HTMLElement;
    expect(wrapper.hasAttribute("data-radix-aspect-ratio-wrapper")).toBe(
      true,
    );
    expect(wrapper.style.paddingBottom).toBe("100%");
    expect(screen.getByAltText("placeholder")).toBeTruthy();
    expect(inner.contains(screen.getByAltText("placeholder"))).toBe(true);
  });

  it("honours a custom ratio", () => {
    render(
      <AspectRatio ratio={16 / 9}>
        <span>wide</span>
      </AspectRatio>,
    );
    const wrapper = document.querySelector(
      "[data-radix-aspect-ratio-wrapper]",
    ) as HTMLElement;
    expect(wrapper.style.paddingBottom).toBe("56.25%");
  });
});
