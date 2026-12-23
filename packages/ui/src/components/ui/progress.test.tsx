// Behavior tests for the Progress primitive. Observable contract:
// role=progressbar with aria-value* attributes mirroring value/min/max,
// and the indicator's translateX transform encoding the fill percentage
// (the wrapper's own styling contract).

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Progress } from "./progress";

afterEach(cleanup);

function indicator(): HTMLElement {
  return document.querySelector(
    '[data-slot="progress-indicator"]',
  ) as HTMLElement;
}

describe("Progress", () => {
  it("exposes min/max but NOT the value (ported quirk — reported)", () => {
    // The wrapper destructures `value` out for the indicator transform and
    // never forwards it to the primitive — so aria-valuenow is missing and
    // screen readers cannot announce the progress. Verbatim-identical to
    // the legacy apps/web Progress.tsx (stage-1 rule: port stays as-is).
    render(<Progress value={40} max={80} />);
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBeNull();
    expect(bar.getAttribute("aria-valuemax")).toBe("80");
    // min defaults to 0
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
  });

  it("the indicator transform encodes the fill percentage", () => {
    render(<Progress value={25} />);
    // translateX(-(100 - 25)%) = -75%
    expect(indicator().style.transform).toBe("translateX(-75%)");
  });

  it("value 0 renders no visible fill", () => {
    render(<Progress value={0} />);
    expect(indicator().style.transform).toBe("translateX(-100%)");
  });

  it("a missing value degrades to the empty state, not NaN", () => {
    // the wrapper guards with (value || 0)
    render(<Progress value={undefined} />);
    expect(indicator().style.transform).toBe("translateX(-100%)");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBeNull();
  });

  it("merges a custom className with the base track classes", () => {
    const { container } = render(<Progress value={50} className="my-progress" />);
    const track = container.firstElementChild as HTMLElement;
    expect(track.getAttribute("data-slot")).toBe("progress");
    expect(track.className).toContain("rounded-full");
    expect(track.className).toContain("my-progress");
  });
});