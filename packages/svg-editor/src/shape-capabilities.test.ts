// shape-capabilities tests (TODO 6.14c) — the classification contract the
// panels (and later the 6.14d context menu) rely on: the map is TOTAL over
// the six v1 kinds and places each where its model geometry allows it.
import { describe, expect, it } from "vitest";

import type { ShapeKind } from "./model";
import { SHAPE_GEOMETRY_CAPABILITIES } from "./shape-capabilities";

/** The six v1 kinds (§3.3) — hardcoded here on purpose: the test pins the
 *  map against the kind list the model actually ships. */
const ALL_KINDS: readonly ShapeKind[] = [
  "rect",
  "ellipse",
  "line",
  "path",
  "polyline",
  "polygon",
];

describe("SHAPE_GEOMETRY_CAPABILITIES", () => {
  it("classifies every shape kind (total map — no kind dropped)", () => {
    for (const kind of ALL_KINDS) {
      expect(SHAPE_GEOMETRY_CAPABILITIES[kind]).toBeDefined();
    }
  });

  it("rect/ellipse/line get editable inputs; path/polyline/polygon readout-only", () => {
    expect(SHAPE_GEOMETRY_CAPABILITIES.rect).toBe("inputs");
    expect(SHAPE_GEOMETRY_CAPABILITIES.ellipse).toBe("inputs");
    expect(SHAPE_GEOMETRY_CAPABILITIES.line).toBe("inputs");
    expect(SHAPE_GEOMETRY_CAPABILITIES.path).toBe("readonly");
    expect(SHAPE_GEOMETRY_CAPABILITIES.polyline).toBe("readonly");
    expect(SHAPE_GEOMETRY_CAPABILITIES.polygon).toBe("readonly");
  });
});