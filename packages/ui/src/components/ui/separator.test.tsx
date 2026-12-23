// Behavior tests for the Separator (radix separator): the decorative
// contract (role=none by default), the orientation attributes, and the
// semantic (non-decorative) separator role.

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Separator } from "./separator";

afterEach(cleanup);

describe("Separator", () => {
  it("defaults to a decorative horizontal separator (role=none)", () => {
    render(<Separator data-testid="sep" />);
    const sep = document.querySelector('[data-slot="separator"]') as HTMLElement;
    expect(sep).toBeTruthy();
    expect(sep.getAttribute("data-testid")).toBe("sep");
    expect(sep.getAttribute("data-orientation")).toBe("horizontal");
    // decorative separators are removed from the a11y tree
    expect(sep.getAttribute("role")).toBe("none");
  });

  it("orientation=vertical records the orientation attributes", () => {
    render(<Separator orientation="vertical" />);
    const sep = document.querySelector(
      '[data-slot="separator"]',
    ) as HTMLElement;
    expect(sep.getAttribute("data-orientation")).toBe("vertical");
    // decorative: still role=none, no aria-orientation
    expect(sep.getAttribute("role")).toBe("none");
  });

  it("decorative={false} makes it a semantic separator", () => {
    render(<Separator decorative={false} />);
    const sep = document.querySelector(
      '[data-slot="separator"]',
    ) as HTMLElement;
    expect(sep.getAttribute("role")).toBe("separator");
  });

  it("a semantic vertical separator announces its aria-orientation", () => {
    render(<Separator orientation="vertical" decorative={false} />);
    const sep = document.querySelector(
      '[data-slot="separator"]',
    ) as HTMLElement;
    expect(sep.getAttribute("role")).toBe("separator");
    expect(sep.getAttribute("aria-orientation")).toBe("vertical");
  });

  it("merges a custom className", () => {
    render(<Separator className="my-sep" />);
    const sep = document.querySelector(
      '[data-slot="separator"]',
    ) as HTMLElement;
    expect(sep.className).toContain("my-sep");
    expect(sep.className).toContain("bg-border");
  });
});
