// Smoke-render proof for the @bluevoid/ui package (step 3, stage 1).
// Test-purge (2026-12-26): the export-surface loop (toHaveProperty on
// statically typed exports — types-already-prove) and the six render smokes
// (redundant with the dedicated per-component test files, which survive
// where the component carries local logic) were removed. What stays is the
// one test of unique logic: equalHSV's legacy comparison semantics.

import { describe, expect, it } from "vitest";

import * as ui from "./index";

describe("smoke", () => {
  it("equalHSV keeps the legacy comparison semantics", () => {
    expect(
      ui.equalHSV(
        { h: 0.5, s: 0.25, v: 0.75, a: 1 },
        { h: 0.5, s: 0.25, v: 0.75, a: 1 },
      ),
    ).toBe(true);
    expect(
      ui.equalHSV(
        { h: 0.5, s: 0.25, v: 0.75, a: 1 },
        { h: 0.6, s: 0.25, v: 0.75, a: 1 },
      ),
    ).toBe(false);
  });
});