// shape-capabilities tests (TODO 6.14c) — the classification contract the
// panels (and later the 6.14d context menu) rely on: the map places each
// kind where its model geometry allows it.
//
// Test-purge (2026-12-26): the "classifies every shape kind (total map)"
// toBeDefined() loop was removed as can-fail-never/types-already-prove —
// SHAPE_GEOMETRY_CAPABILITIES is a static Record<ShapeKind, …> literal, so
// every key's existence is enforced by tsc (the source's own JSDoc says so)
// and the runtime check could never fail. The value pin below stays: which
// variant each kind maps to is a real contract the panels read.
import { describe, expect, it } from "vitest";

import { SHAPE_GEOMETRY_CAPABILITIES } from "./shape-capabilities";

describe("SHAPE_GEOMETRY_CAPABILITIES", () => {
  it("rect/ellipse/line get editable inputs; path/polyline/polygon readout-only", () => {
    expect(SHAPE_GEOMETRY_CAPABILITIES.rect).toBe("inputs");
    expect(SHAPE_GEOMETRY_CAPABILITIES.ellipse).toBe("inputs");
    expect(SHAPE_GEOMETRY_CAPABILITIES.line).toBe("inputs");
    expect(SHAPE_GEOMETRY_CAPABILITIES.path).toBe("readonly");
    expect(SHAPE_GEOMETRY_CAPABILITIES.polyline).toBe("readonly");
    expect(SHAPE_GEOMETRY_CAPABILITIES.polygon).toBe("readonly");
  });
});