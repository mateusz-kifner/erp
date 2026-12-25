// geometry.ts tests — pure matrix + shape geometry (stage S2).
// Pure, offline, no DOM. Proof areas per §7-S2 + the kickoff bar:
//   - matrix math verified against the S1 test-side reference helpers
//     (§7 handoff: production must agree numerically) + invert round-trips
//   - bounds/handles math per kind (shapeLocalBox/worldBox/handlePositions/
//     handleHit), rotated shapes via transforms
//   - HIT-TESTING CORRECTNESS PER SHAPE KIND, including rotated shapes via
//     an INJECTED synthetic CTM — the zoom-correctness risk §8.15 pins
//   - multi-selection geometry (selectionWorldBox / shapesInRect)
//   - zoomAtPoint fixed-point + clamps (§2.1.1, incl. the plan-formula
//     correction recorded in geometry.ts)

import { describe, expect, it } from "vitest";
import {
  createDefaultStyle,
  createDefaultView,
  IDENTITY_MATRIX,
  ZOOM_MAX,
  ZOOM_MIN,
  type EditorViewState,
  type EllipseShape,
  type LineShape,
  type Matrix6,
  type PathShape,
  type PolygonShape,
  type PolylineShape,
  type RectShape,
  type Shape,
} from "./model";
import {
  applyToPoint,
  boxEdgePoint,
  gizmoRotationDeg,
  handleHit,
  handlePositions,
  invert,
  matrixRotationDeg,
  mul,
  pathWorldBox,
  pointInShape,
  rotateDeg,
  rotationAround,
  scale,
  scaleAround,
  selectionWorldBox,
  shapeLocalBox,
  shapeWorldBox,
  shapesInRect,
  skewXDeg,
  skewYDeg,
  topmostAt,
  translate,
  unrotatedMatrix,
  worldBox,
  zoomAtPoint,
  ROTATE_HANDLE_OFFSET,
  type WorldBox,
} from "./geometry";

// ---------------------------------------------------------------------------
// Shape builders (commands.test.ts pattern)
// ---------------------------------------------------------------------------

function makeRect(id: string, overrides: Partial<RectShape> = {}): RectShape {
  return {
    id,
    kind: "rect",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  };
}

function makeEllipse(
  id: string,
  overrides: Partial<EllipseShape> = {},
): EllipseShape {
  return {
    id,
    kind: "ellipse",
    cx: 0,
    cy: 0,
    rx: 10,
    ry: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  };
}

function makeLine(id: string, overrides: Partial<LineShape> = {}): LineShape {
  return {
    id,
    kind: "line",
    x1: 0,
    y1: 0,
    x2: 10,
    y2: 0,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  };
}

function makePath(id: string, d: string, overrides: Partial<PathShape> = {}): PathShape {
  return {
    id,
    kind: "path",
    d,
    fillRule: "nonzero",
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  };
}

function makePolyline(
  id: string,
  points: readonly (readonly [number, number])[],
  overrides: Partial<PolylineShape> = {},
): PolylineShape {
  return {
    id,
    kind: "polyline",
    points,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  };
}

function makePolygon(
  id: string,
  points: readonly (readonly [number, number])[],
  overrides: Partial<PolygonShape> = {},
): PolygonShape {
  return {
    id,
    kind: "polygon",
    points,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Matrix ops — vs the S1 reference helpers + semantics
// ---------------------------------------------------------------------------

// The reference formulas, verbatim from S1's commands.test.ts /
// editor-store.test.ts (the §7 handoff note: production must agree).
function refMul(a: Matrix6, b: Matrix6): Matrix6 {
  const [a1, b1, c1, d1, e1, f1] = a;
  const [a2, b2, c2, d2, e2, f2] = b;
  return [
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ];
}

function refApply(m: Matrix6, x: number, y: number): readonly [number, number] {
  const [a, b, c, d, e, f] = m;
  return [a * x + c * y + e, b * x + d * y + f];
}

/**
 * Element-wise close comparison — trig-based matrices (rotateDeg/skewDeg)
 * carry float noise (cos 90° ≈ 6.1e-17), so exact toEqual is wrong here.
 */
function expectPoint(
  p: readonly [number, number],
  x: number,
  y: number,
): void {
  expect(p[0]).toBeCloseTo(x, 9);
  expect(p[1]).toBeCloseTo(y, 9);
}

const SAMPLE_A: Matrix6 = [2, 1, 0.5, 3, 10, 20];
const SAMPLE_B: Matrix6 = [0.5, -0.25, 1.5, 2, -7, 4];

describe("matrix operations", () => {
  it("mul agrees with the S1 reference formula", () => {
    const a = mul(SAMPLE_A, SAMPLE_B);
    const b = refMul(SAMPLE_A, SAMPLE_B);
    for (let i = 0; i < 6; i += 1) {
      expect(a[i]).toBeCloseTo(b[i] as number, 12);
    }
  });

  it("mul applies b FIRST (SVG transform-list order)", () => {
    // translate ∘ rotate: (1,0) → rotate90 → (0,1) → translate → (10,1).
    const m = mul(translate(10, 0), rotateDeg(90));
    expectPoint(applyToPoint(m, 1, 0), 10, 1);
    // The reverse order gives a different answer.
    const m2 = mul(rotateDeg(90), translate(10, 0));
    expectPoint(applyToPoint(m2, 1, 0), 0, 11);
  });

  it("applyToPoint agrees with the reference + identity is a no-op", () => {
    expect(applyToPoint(IDENTITY_MATRIX, 3, 4)).toEqual([3, 4]);
    expect(applyToPoint(SAMPLE_A, 1, 2)).toEqual(refApply(SAMPLE_A, 1, 2));
    expect(applyToPoint(SAMPLE_B, -5, 2.5)).toEqual(refApply(SAMPLE_B, -5, 2.5));
  });

  it("invert round-trips: m·m⁻¹ = m⁻¹·m = I for varied matrices", () => {
    const matrices: Matrix6[] = [
      translate(5, 7),
      rotateDeg(30),
      scale(2, 3),
      skewXDeg(20),
      skewYDeg(-15),
      rotationAround(10, 10, 45),
      mul(mul(translate(3, 4), scale(2, 2)), rotateDeg(60)),
      SAMPLE_A,
    ];
    for (const m of matrices) {
      const inv = invert(m);
      expect(inv).not.toBeNull();
      if (inv === null) continue;
      const rt1 = mul(inv, m);
      const rt2 = mul(m, inv);
      for (let i = 0; i < 6; i += 1) {
        const ref = IDENTITY_MATRIX[i] ?? 0;
        expect(rt1[i]).toBeCloseTo(ref, 9);
        expect(rt2[i]).toBeCloseTo(ref, 9);
      }
    }
  });

  it("invert returns null for strictly singular / non-finite matrices", () => {
    expect(invert([0, 0, 0, 0, 0, 0])).toBeNull();
    expect(invert([2, 0, 0, 0, 5, 5])).toBeNull(); // det = 0
    expect(invert([1, 0, 0, 1, Number.NaN, 0])).toBeNull();
  });

  it("translate / scale / rotateDeg / rotationAround semantics", () => {
    expectPoint(applyToPoint(translate(3, 4), 1, 1), 4, 5);
    expectPoint(applyToPoint(scale(2, 3), 1, 1), 2, 3);
    // SVG y-down: a positive angle turns the x-axis toward the y-axis.
    expectPoint(applyToPoint(rotateDeg(90), 1, 0), 0, 1);
    // rotationAround fixes its center.
    expectPoint(applyToPoint(rotationAround(5, 5, 90), 5, 5), 5, 5);
    // (10,5) rotated 90° about (5,5) → (5,10).
    expectPoint(applyToPoint(rotationAround(5, 5, 90), 10, 5), 5, 10);
  });

  it("skewXDeg / skewYDeg match the SVG transform definitions", () => {
    // skewX(a): x' = x + tan(a)·y → (0,2) at 45° → (2,2).
    expectPoint(applyToPoint(skewXDeg(45), 0, 2), 2, 2);
    // skewY(a): y' = y + tan(a)·x → (2,0) at 45° → (2,2).
    expectPoint(applyToPoint(skewYDeg(45), 2, 0), 2, 2);
    expect(skewXDeg(0)).toEqual(IDENTITY_MATRIX);
    expect(skewYDeg(0)).toEqual(IDENTITY_MATRIX);
  });
});

// ---------------------------------------------------------------------------
// shapeLocalBox / worldBox / shapeWorldBox / pathWorldBox
// ---------------------------------------------------------------------------

describe("shapeLocalBox", () => {
  it("rect: the base box; negative extents normalize", () => {
    expect(
      shapeLocalBox(makeRect("r", { x: 10, y: 20, width: 30, height: 40 })),
    ).toEqual({ x: 10, y: 20, width: 30, height: 40 });
    expect(
      shapeLocalBox(makeRect("r", { x: 10, y: 20, width: -30, height: -40 })),
    ).toEqual({ x: -20, y: -20, width: 30, height: 40 });
  });

  it("ellipse: center ± radii", () => {
    expect(
      shapeLocalBox(makeEllipse("e", { cx: 10, cy: 10, rx: 30, ry: 20 })),
    ).toEqual({ x: -20, y: -10, width: 60, height: 40 });
  });

  it("line: endpoint min/max (zero-thickness axes stay zero)", () => {
    expect(
      shapeLocalBox(makeLine("l", { x1: 40, y1: 40, x2: 10, y2: 10 })),
    ).toEqual({ x: 10, y: 10, width: 30, height: 30 });
    expect(shapeLocalBox(makeLine("l", { x1: 0, y1: 5, x2: 10, y2: 5 }))).toEqual({
      x: 0,
      y: 5,
      width: 10,
      height: 0,
    });
  });

  it("polyline / polygon: min/max of points; empty → zero box", () => {
    const pts: readonly (readonly [number, number])[] = [
      [5, 5],
      [-5, 2],
      [3, 9],
    ];
    expect(shapeLocalBox(makePolyline("pl", pts))).toEqual({
      x: -5,
      y: 2,
      width: 10,
      height: 7,
    });
    expect(shapeLocalBox(makePolygon("pg", pts))).toEqual({
      x: -5,
      y: 2,
      width: 10,
      height: 7,
    });
    expect(shapeLocalBox(makePolyline("pl", []))).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
  });

  it("path: via flattening (the shapeLocalBox seam works for all 6 kinds)", () => {
    expect(
      shapeLocalBox(makePath("p", "M0 0 L10 0 L10 5 Z")),
    ).toEqual({ x: 0, y: 0, width: 10, height: 5 });
  });
});

describe("worldBox / shapeWorldBox / pathWorldBox", () => {
  it("identity transform leaves the box unchanged", () => {
    const box: WorldBox = { x: 10, y: 20, width: 30, height: 40 };
    expect(worldBox(box, IDENTITY_MATRIX)).toEqual(box);
  });

  it("translation shifts the box", () => {
    const box: WorldBox = { x: 0, y: 0, width: 10, height: 10 };
    expect(worldBox(box, translate(100, 50))).toEqual({
      x: 100,
      y: 50,
      width: 10,
      height: 10,
    });
  });

  it("rotation grows the AABB to the rotated extent (10×10 at 45°)", () => {
    const box: WorldBox = { x: 0, y: 0, width: 10, height: 10 };
    const wb = worldBox(box, rotateDeg(45));
    const s = 10 * Math.SQRT2;
    expect(wb.width).toBeCloseTo(s, 9);
    expect(wb.height).toBeCloseTo(s, 9);
    expect(wb.x).toBeCloseTo(-s / 2, 9);
    expect(wb.y).toBeCloseTo(0, 9);
  });

  it("shapeWorldBox = local box × transform; rotation about the center is a box fixed point", () => {
    const rect = makeRect("r", {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      transform: rotationAround(5, 5, 90),
    });
    // Rotating a square 90° about its center maps the box onto itself.
    expect(shapeWorldBox(rect)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
    const moved = makeRect("r", {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      transform: translate(100, 0),
    });
    expect(shapeWorldBox(moved)).toEqual({ x: 100, y: 0, width: 10, height: 10 });
  });

  it("pathWorldBox = flattened points × transform (the plan-named API)", () => {
    const path = makePath("p", "M0 0 L10 0 L10 5 Z", {
      transform: translate(5, 5),
    });
    expect(pathWorldBox(path)).toEqual({ x: 5, y: 5, width: 10, height: 5 });
    // Consistency: identical to the generic shape path for the same shape.
    expect(pathWorldBox(path)).toEqual(shapeWorldBox(path));
  });
});

// ---------------------------------------------------------------------------
// pointInShape — hit-testing per shape kind (the §7-S2 proof area)
// ---------------------------------------------------------------------------

describe("pointInShape — per-kind geometric fill region", () => {
  it("rect: inside / outside / boundary", () => {
    const r = makeRect("r", { x: 10, y: 10, width: 20, height: 10 });
    expect(pointInShape(r, 20, 15)).toBe(true); // center
    expect(pointInShape(r, 35, 15)).toBe(false); // past the right edge
    expect(pointInShape(r, 5, 15)).toBe(false);
    // Boundary inclusive (corner).
    expect(pointInShape(r, 10, 10)).toBe(true);
    expect(pointInShape(r, 30, 20)).toBe(true);
  });

  it("rect: translation in the transform is honored (local→world)", () => {
    const r = makeRect("r", {
      x: 10,
      y: 10,
      width: 20,
      height: 10,
      transform: translate(100, 50),
    });
    // Local (15, 15) → world (115, 65) — inside.
    expect(pointInShape(r, 115, 65)).toBe(true);
    // World (15, 15) is nowhere near the translated rect.
    expect(pointInShape(r, 15, 15)).toBe(false);
  });

  it("rect: ROTATED hit-testing — the local box must NOT decide the hit", () => {
    // 20×20 axis-aligned at the origin, rotated 45° about its center.
    const r = makeRect("r", {
      x: 0,
      y: 0,
      width: 20,
      height: 20,
      transform: rotationAround(10, 10, 45),
    });
    expect(pointInShape(r, 10, 10)).toBe(true); // center — always inside
    // A world point 14 units right of the center: inside the rotated
    // diamond (half-diagonal ≈ 14.14) but OUTSIDE the local box.
    expect(pointInShape(r, 24, 10)).toBe(true);
    expect(pointInShape(r, 29, 10)).toBe(false); // beyond the tip
  });

  it("ellipse: inside / outside / boundary on the unit circle", () => {
    const e = makeEllipse("e", { rx: 10, ry: 5 });
    expect(pointInShape(e, 0, 0)).toBe(true);
    expect(pointInShape(e, 9, 0)).toBe(true);
    expect(pointInShape(e, 10, 0)).toBe(true); // boundary inclusive
    expect(pointInShape(e, 0, 5)).toBe(true); // boundary inclusive
    expect(pointInShape(e, 10.5, 0)).toBe(false);
    expect(pointInShape(e, 0, 5.5)).toBe(false);
    // Off-axis but on the ellipse: (10·cos60°, 5·sin60°) = (5, 4.330).
    expect(pointInShape(e, 5, 5 * Math.sqrt(3) / 2)).toBe(true);
  });

  it("ellipse: zero radius → only the center hits", () => {
    const e = makeEllipse("e", { rx: 0, ry: 5 });
    expect(pointInShape(e, 0, 0)).toBe(true);
    expect(pointInShape(e, 0.5, 0)).toBe(false);
  });

  it("line: grab band = max(strokeWidth, MIN_STROKE_GRAB) perpendicular to the segment", () => {
    // Default style strokeWidth — check the grab width against the model.
    const sw = makeLine("l").style.strokeWidth;
    const grab = Math.max(sw, 4);
    const l = makeLine("l", { x1: 0, y1: 0, x2: 10, y2: 0 });
    expect(pointInShape(l, 5, 0)).toBe(true); // on the line
    expect(pointInShape(l, 5, grab)).toBe(true); // inside the band
    expect(pointInShape(l, 5, grab + 0.5)).toBe(false); // just outside
    expect(pointInShape(l, 16, 0)).toBe(false); // beyond the end cap
    expect(pointInShape(l, -6, 0)).toBe(false); // before the start cap
    // Endpoints hit.
    expect(pointInShape(l, 0, 0)).toBe(true);
    expect(pointInShape(l, 10, 0)).toBe(true);
  });

  it("line: a fat stroke widens the grab band", () => {
    const l = makeLine("l", { style: { ...createDefaultStyle(), strokeWidth: 10 } });
    expect(pointInShape(l, 5, 9)).toBe(true);
    expect(pointInShape(l, 5, 10.5)).toBe(false);
  });

  it("line: a DIAGONAL line's band is perpendicular, not an AABB", () => {
    const l = makeLine("l", { x1: 0, y1: 0, x2: 10, y2: 10 });
    // Midpoint (5,5) is on the line. (5+2, 5) is 2/√2 ≈ 1.41 away → in-band.
    expect(pointInShape(l, 5, 5)).toBe(true);
    expect(pointInShape(l, 7, 5)).toBe(true);
    // (9, 1) is ~5.66 from the line — outside the band.
    expect(pointInShape(l, 9, 1)).toBe(false);
  });

  it("polyline: hit along any segment, miss between the strokes", () => {
    const p = makePolyline("pl", [
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    expect(pointInShape(p, 5, 0)).toBe(true); // first segment
    expect(pointInShape(p, 10, 5)).toBe(true); // second segment
    expect(pointInShape(p, 5, 5)).toBe(false); // inside the elbow, no stroke
  });

  it("polygon: enclosed area counts under the nonzero rule", () => {
    const poly = makePolygon("pg", [
      [0, 0],
      [20, 0],
      [0, 20],
    ]);
    expect(pointInShape(poly, 5, 5)).toBe(true); // inside
    expect(pointInShape(poly, 15, 15)).toBe(false); // outside the hypotenuse
  });

  it("path: nonzero square inside/outside", () => {
    const p = makePath("p", "M0 0 L10 0 L10 10 L0 10 Z");
    expect(pointInShape(p, 5, 5)).toBe(true);
    expect(pointInShape(p, 15, 5)).toBe(false);
  });

  it("path: evenodd hole — the hole is a MISS", () => {
    const p = makePath(
      "p",
      "M0 0 L100 0 L100 100 L0 100 Z M25 25 L75 25 L75 75 L25 75 Z",
      { fillRule: "evenodd" },
    );
    expect(pointInShape(p, 50, 50)).toBe(false); // in the hole
    expect(pointInShape(p, 10, 10)).toBe(true); // in the ring
  });

  it("path: transform moves the hit region with the shape", () => {
    const p = makePath("p", "M0 0 L10 0 L10 10 L0 10 Z", {
      transform: translate(100, 100),
    });
    expect(pointInShape(p, 105, 105)).toBe(true);
    expect(pointInShape(p, 5, 5)).toBe(false);
  });

  it("path: malformed d never throws — always a miss", () => {
    const p = makePath("p", "M garbage");
    expect(pointInShape(p, 0, 0)).toBe(false);
    expect(pointInShape(p, 1e6, 1e6)).toBe(false);
  });

  it("degenerate shapes: empty polyline / empty path never hit", () => {
    expect(pointInShape(makePolyline("pl", []), 0, 0)).toBe(false);
    expect(pointInShape(makePath("p", ""), 0, 0)).toBe(false);
  });

  it("a SINGULAR transform makes the shape unhittable (invert fails)", () => {
    const r = makeRect("r", { transform: [2, 0, 0, 0, 0, 0] });
    expect(pointInShape(r, 5, 5)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// topmostAt — z-order + hit model
// ---------------------------------------------------------------------------

describe("topmostAt", () => {
  const shapes: Shape[] = [
    makeRect("bottom", { x: 0, y: 0, width: 10, height: 10 }),
    makeRect("middle", { x: 5, y: 5, width: 10, height: 10 }),
    makeRect("top", { x: 2, y: 2, width: 4, height: 4 }),
  ];

  it("the LAST (topmost) shape containing the point wins", () => {
    // (3,3) is inside all three → "top" (document order = z-order).
    expect(topmostAt(shapes, 3, 3)?.id).toBe("top");
    // (8,8) is inside bottom + middle only → "middle".
    expect(topmostAt(shapes, 8, 8)?.id).toBe("middle");
  });

  it("null when the point is in no shape", () => {
    expect(topmostAt(shapes, 50, 50)).toBeNull();
  });

  it("empty stack → null", () => {
    expect(topmostAt([], 0, 0)).toBeNull();
  });

  it("a rotated shape is found through its INJECTED CTM path (§8.15 seam)", () => {
    // The editor calls topmostAt with WORLD coordinates; the shape's own
    // transform (set at import/edit time) is what the module consumes.
    const rotated = makeRect("rot", {
      x: 0,
      y: 0,
      width: 20,
      height: 20,
      transform: rotationAround(10, 10, 45),
    });
    const stack: Shape[] = [rotated];
    expect(topmostAt(stack, 10, 10)?.id).toBe("rot");
    expect(topmostAt(stack, 24, 10)?.id).toBe("rot"); // rotated tip region
    expect(topmostAt(stack, 29, 10)).toBeNull(); // outside the diamond
  });
});

// ---------------------------------------------------------------------------
// Zoom-correctness: hit-testing under an injected CTM (§8.15 risk)
// ---------------------------------------------------------------------------

describe("hit-testing under an injected CTM (§8.15 zoom-correctness)", () => {
  // The editor's contract (§2.1.2/§3.7): screen ↔ world goes through an
  // INJECTED CTM; the geometry module must never read the DOM/zoom itself.
  // These tests emulate the editor's coordinate pipeline end to end:
  //   world = CTM⁻¹ · screen  →  pointInShape / topmostAt.
  const ctm: Matrix6 = [2.5, 0, 0, 2.5, 40, 25]; // zoom 2.5 + pan (40, 25)

  it("a user-space point maps to the same screen pixel at zoom 2.5", () => {
    const [sx, sy] = applyToPoint(ctm, 20, 20);
    expect(sx).toBeCloseTo(90, 9); // 2.5·20 + 40
    expect(sy).toBeCloseTo(75, 9); // 2.5·20 + 25
  });

  it("screen → world → hit round-trips exactly (inverse-CTM invariant)", () => {
    const inv = invert(ctm);
    expect(inv).not.toBeNull();
    if (!inv) throw new Error("test setup: CTM must be invertible");
    const shape = makeRect("r", {
      x: 10,
      y: 10,
      width: 40,
      height: 30,
      transform: rotationAround(30, 25, 30),
    });
    const insideUser: [number, number] = [20, 20]; // inside the rect's local box
    // Screen point of the user-space point:
    const [sx, sy] = applyToPoint(ctm, insideUser[0], insideUser[1]);
    // Back through the inverse — must land on the original user point.
    const [ux, uy] = applyToPoint(inv, sx, sy);
    expect(ux).toBeCloseTo(insideUser[0], 9);
    expect(uy).toBeCloseTo(insideUser[1], 9);
    // And the hit tests agree on the user-space point.
    expect(pointInShape(shape, ux, uy)).toBe(true);
    expect(topmostAt([shape], ux, uy)?.id).toBe("r");
  });

  it("a screen point OUTSIDE every shape misses after the inverse map", () => {
    const inv = invert(ctm);
    expect(inv).not.toBeNull();
    if (!inv) throw new Error("test setup: CTM must be invertible");
    const shape = makeRect("r", { x: 10, y: 10, width: 40, height: 30 });
    // Screen (200, 200) → user ((200−40)/2.5, (200−25)/2.5) = (64, 70) —
    // outside the rect.
    const [ux, uy] = applyToPoint(inv, 200, 200);
    expect(pointInShape(shape, ux, uy)).toBe(false);
    expect(topmostAt([shape], ux, uy)).toBeNull();
  });

  it("a zoomed-OUT CTM (0.5) also round-trips", () => {
    const out: Matrix6 = [0.5, 0, 0, 0.5, -10, -5];
    const inv = invert(out);
    expect(inv).not.toBeNull();
    if (!inv) throw new Error("test setup: CTM must be invertible");
    const shape = makeEllipse("e", { rx: 10, ry: 10 });
    const [sx, sy] = applyToPoint(out, 4, 6); // user point on screen
    const [ux, uy] = applyToPoint(inv, sx, sy);
    expect(ux).toBeCloseTo(4, 9);
    expect(uy).toBeCloseTo(6, 9);
    expect(pointInShape(shape, ux, uy)).toBe(true);
  });

  it("handle hit-testing works under the CTM pipeline (handles are user-space)", () => {
    const box: WorldBox = { x: 0, y: 0, width: 100, height: 50 };
    const handles = handlePositions(box);
    // The se handle sits at user (100, 50) → screen (290, 150).
    const se = handles[4];
    if (!se) throw new Error("test setup: se handle missing");
    const [sx, sy] = applyToPoint(ctm, se.x, se.y);
    const inv = invert(ctm);
    if (!inv) throw new Error("test setup: CTM must be invertible");
    const [ux, uy] = applyToPoint(inv, sx, sy);
    expect(handleHit(handles, ux, uy)?.id).toBe("se");
  });
});

// ---------------------------------------------------------------------------
// handlePositions / handleHit
// ---------------------------------------------------------------------------

describe("handlePositions", () => {
  const box: WorldBox = { x: 0, y: 0, width: 100, height: 50 };

  it("8 corners/midpoints + the rotate handle above the top edge", () => {
    const handles = handlePositions(box);
    expect(handles).toHaveLength(9);
    expect(handles.map((h) => h.id)).toEqual([
      "nw", "n", "ne", "e", "se", "s", "sw", "w", "rotate",
    ]);
    expect(handles[0]).toEqual({ id: "nw", x: 0, y: 0 });
    expect(handles[1]).toEqual({ id: "n", x: 50, y: 0 });
    expect(handles[2]).toEqual({ id: "ne", x: 100, y: 0 });
    expect(handles[3]).toEqual({ id: "e", x: 100, y: 25 });
    expect(handles[4]).toEqual({ id: "se", x: 100, y: 50 });
    expect(handles[5]).toEqual({ id: "s", x: 50, y: 50 });
    expect(handles[6]).toEqual({ id: "sw", x: 0, y: 50 });
    expect(handles[7]).toEqual({ id: "w", x: 0, y: 25 });
    expect(handles[8]).toEqual({ id: "rotate", x: 50, y: -ROTATE_HANDLE_OFFSET });
  });

  it("the rotate offset is honored for non-zero boxes (and overridable)", () => {
    const handles = handlePositions({ x: 200, y: 300, width: 40, height: 20 });
    const rotate = handles.find((h) => h.id === "rotate");
    expect(rotate).toEqual({ id: "rotate", x: 220, y: 300 - ROTATE_HANDLE_OFFSET });
    // Custom offset (e.g. a zoom-scaled chrome value from the renderer).
    const tight = handlePositions(box, 10);
    expect(tight[8]).toEqual({ id: "rotate", x: 50, y: -10 });
  });

  // TODO 6.14b — the rotate handle orbits with the object's rotation.
  it("rotationDeg orbits ONLY the rotate handle (resize handles stay on the AABB)", () => {
    const plain = handlePositions(box);
    const rotated = handlePositions(box, ROTATE_HANDLE_OFFSET, 90);
    // The 8 resize handles are untouched — the world AABB anchors
    // move/scale/snap (recorded behavior).
    for (let i = 0; i < 8; i += 1) {
      expect(rotated[i]).toEqual(plain[i]);
    }
    // Canonical rotate position (50, −24) rotated 90° CW about the center
    // (50, 25): distance 25 + 24 = 49, now pointing RIGHT → (99, 25).
    expect(rotated[8]).toEqual({ id: "rotate", x: expect.closeTo(99, 9), y: expect.closeTo(25, 9) });
  });

  it("rotationDeg 0 reproduces the pre-6.14b placement EXACTLY", () => {
    expect(handlePositions(box, 24, 0)).toEqual(handlePositions(box, 24));
  });
});

// ---------------------------------------------------------------------------
// matrixRotationDeg / gizmoRotationDeg / unrotatedMatrix / boxEdgePoint
// (TODO 6.14b — rotation tracking + reset)
// ---------------------------------------------------------------------------

describe("matrixRotationDeg / gizmoRotationDeg (TODO 6.14b)", () => {
  it("reads the encoded rotation angle in degrees", () => {
    expect(matrixRotationDeg(IDENTITY_MATRIX)).toBe(0);
    expect(matrixRotationDeg(rotateDeg(90))).toBeCloseTo(90, 9);
    expect(matrixRotationDeg(rotateDeg(-45))).toBeCloseTo(-45, 9);
    // Translation does not affect the angle…
    expect(matrixRotationDeg(mul(translate(7, -3), rotateDeg(30)))).toBeCloseTo(30, 9);
    // …nor does uniform scale (the x-axis image's DIRECTION is the angle).
    expect(matrixRotationDeg(mul(scale(2, 2), rotateDeg(30)))).toBeCloseTo(30, 9);
    // Degenerate matrix (a = b = 0) reads 0 — atan2(0, 0), never throws.
    expect(matrixRotationDeg([0, 0, 0, 0, 0, 0])).toBe(0);
  });

  it("gizmoRotationDeg = the FIRST shape's angle (document order); empty → 0", () => {
    expect(gizmoRotationDeg([])).toBe(0);
    const a = makeRect("a", { transform: rotateDeg(30) });
    const b = makeRect("b", { transform: rotateDeg(60) });
    expect(gizmoRotationDeg([a])).toBeCloseTo(30, 9);
    // Multi-selection tracks the first member (recorded judgment).
    expect(gizmoRotationDeg([a, b])).toBeCloseTo(30, 9);
    expect(gizmoRotationDeg([b, a])).toBeCloseTo(60, 9);
  });
});

describe("boxEdgePoint (TODO 6.14b — the rotate-stem anchor)", () => {
  const b: WorldBox = { x: 0, y: 0, width: 100, height: 50 };

  it("exits through the edge the direction points at", () => {
    expectPoint(boxEdgePoint(b, 0, -1), 50, 0); // up → top-edge midpoint
    expectPoint(boxEdgePoint(b, 1, 0), 100, 25); // right → right-edge midpoint
    expectPoint(boxEdgePoint(b, 0, 1), 50, 50); // down → bottom-edge midpoint
    expectPoint(boxEdgePoint(b, -1, 0), 0, 25); // left → left-edge midpoint
  });

  it("zero direction → the center (degenerate — never throws)", () => {
    expectPoint(boxEdgePoint(b, 0, 0), 50, 25);
  });
});

describe("unrotatedMatrix (TODO 6.14b — the reset-rotation math)", () => {
  it("rotation-free shape → the SAME reference (no-op discipline)", () => {
    const shape = makeRect("r", { transform: translate(5, 7) });
    expect(unrotatedMatrix(shape)).toBe(shape.transform);
  });

  it("shape rotated about its OWN center returns to rotation 0 in place", () => {
    // rect 0,0 → 20,10 (center 10,5) rotated 90° about its center.
    const shape = makeRect("r", {
      width: 20,
      height: 10,
      transform: rotationAround(10, 5, 90),
    });
    const result = unrotatedMatrix(shape);
    expect(matrixRotationDeg(result)).toBeCloseTo(0, 9);
    // In place: the pivot is the world-box center, so the center stands.
    const before = shapeWorldBox(shape);
    const after = worldBox(shapeLocalBox(shape), result);
    expect(after.x + after.width / 2).toBeCloseTo(before.x + before.width / 2, 9);
    expect(after.y + after.height / 2).toBeCloseTo(before.y + before.height / 2, 9);
  });

  it("shape rotated about an EXTERNAL pivot stays in place too", () => {
    // rotateDeg(90) about the origin — the shape MOVED away from its base
    // box; the reset must not move it back or forward.
    const shape = makeRect("r", {
      width: 20,
      height: 10,
      transform: rotateDeg(90),
    });
    const result = unrotatedMatrix(shape);
    expect(matrixRotationDeg(result)).toBeCloseTo(0, 9);
    const before = shapeWorldBox(shape);
    const after = worldBox(shapeLocalBox(shape), result);
    expect(after.x + after.width / 2).toBeCloseTo(before.x + before.width / 2, 9);
    expect(after.y + after.height / 2).toBeCloseTo(before.y + before.height / 2, 9);
  });

  it("scale survives — only the rotation component is removed", () => {
    // scale(2) composed with rotate(90): the reset must leave the ×2.
    const shape = makeRect("r", {
      transform: mul(rotateDeg(90), scale(2, 2)),
    });
    const result = unrotatedMatrix(shape);
    expect(matrixRotationDeg(result)).toBeCloseTo(0, 9);
    expect(result[0]).toBeCloseTo(2, 9);
    expect(result[1]).toBeCloseTo(0, 9);
    expect(result[2]).toBeCloseTo(0, 9);
    expect(result[3]).toBeCloseTo(2, 9);
  });
});

describe("handleHit", () => {
  const box: WorldBox = { x: 0, y: 0, width: 100, height: 50 };
  const handles = handlePositions(box);

  it("hits the handle under the cursor", () => {
    expect(handleHit(handles, 100, 50)?.id).toBe("se");
    expect(handleHit(handles, 50, 0)?.id).toBe("n");
    expect(handleHit(handles, 50, -ROTATE_HANDLE_OFFSET)?.id).toBe("rotate");
  });

  it("the hit radius is inclusive at the edge, exclusive past it", () => {
    // (93,50) is 7 away from se (100,50) → inside HANDLE_HIT_RADIUS=8.
    expect(handleHit(handles, 93, 50)?.id).toBe("se");
    // (91.5,50) is 8.5 away → outside.
    expect(handleHit(handles, 91.5, 50)).toBeNull();
    // Exactly at the radius counts as a hit (inclusive boundary).
    expect(handleHit(handles, 92, 50)?.id).toBe("se");
  });

  it("nearest wins when two handles overlap the cursor", () => {
    // n is at (50,0), e at (100,25): (55, 0) is 5 from n, ~45 from e → n.
    expect(handleHit(handles, 55, 0)?.id).toBe("n");
    // Equidistant between nw (0,0) and n (50,0): (25,0) is 25 from both —
    // with a 25.5 radius BOTH are in range and the tie must resolve to the
    // FIRST array entry (recorded tie-break; pinned against a <= tie bug).
    expect(handleHit(handles, 25, 0, 25.5)?.id).toBe("nw");
  });

  it("empty handles → null", () => {
    expect(handleHit([], 0, 0)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// selectionWorldBox / shapesInRect
// ---------------------------------------------------------------------------

describe("selectionWorldBox", () => {
  it("empty selection → null", () => {
    expect(selectionWorldBox([])).toBeNull();
  });

  it("a single shape's world box", () => {
    expect(selectionWorldBox([makeRect("r", { x: 5, y: 5, width: 10, height: 10 })])).toEqual({
      x: 5,
      y: 5,
      width: 10,
      height: 10,
    });
  });

  it("union of disjoint boxes", () => {
    const union = selectionWorldBox([
      makeRect("a", { x: 0, y: 0, width: 10, height: 10 }),
      makeRect("b", { x: 30, y: 40, width: 10, height: 10 }),
    ]);
    expect(union).toEqual({ x: 0, y: 0, width: 40, height: 50 });
  });

  it("union accounts for each member's transform (rotated member)", () => {
    const rotated = makeRect("rot", {
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      transform: rotateDeg(45),
    });
    const union = selectionWorldBox([
      makeRect("a", { x: 0, y: 0, width: 10, height: 10 }),
      rotated,
    ]);
    const s = 10 * Math.SQRT2;
    // The rotated member spans [-s/2, s/2] × [0, s] in world coords.
    if (!union) throw new Error("test setup: union must exist");
    expect(union.x).toBeCloseTo(-s / 2, 9);
    expect(union.y).toBeCloseTo(0, 9);
    expect(union.width).toBeCloseTo(s / 2 + 10, 9);
    expect(union.height).toBeCloseTo(s, 9);
  });
});

describe("shapesInRect", () => {
  const a = makeRect("a", { x: 0, y: 0, width: 10, height: 10 });
  const b = makeRect("b", { x: 30, y: 30, width: 10, height: 10 });
  const shapes: Shape[] = [a, b];

  it("marquee enclosing one shape hits only that shape", () => {
    const hits = shapesInRect(shapes, { x: 5, y: 5, width: 20, height: 20 });
    expect(hits).toEqual(["a"]);
  });

  it("intersections are inclusive on touching edges", () => {
    // Rect starting exactly at a's right edge (x=10) touches a → counts.
    const hits = shapesInRect(shapes, { x: 10, y: 0, width: 5, height: 5 });
    expect(hits).toEqual(["a"]);
  });

  it("a disjoint marquee hits nothing", () => {
    expect(shapesInRect(shapes, { x: 100, y: 100, width: 5, height: 5 })).toEqual([]);
    expect(shapesInRect([], { x: 0, y: 0, width: 10, height: 10 })).toEqual([]);
  });

  it("results keep document order", () => {
    const hits = shapesInRect(shapes, { x: -10, y: -10, width: 100, height: 100 });
    expect(hits).toEqual(["a", "b"]);
  });
});

// ---------------------------------------------------------------------------
// zoomAtPoint — fixed-point zoom + clamps (§2.1.1, with the plan-formula
// correction: pan' = userPoint − (userPoint − pan)·(zoom/zoom')).
// ---------------------------------------------------------------------------

describe("zoomAtPoint", () => {
  it("pins the user point: the screen position of userPoint is invariant", () => {
    // screen = (user − pan)·zoom. Zoom 1 → 2 about (100, 50):
    //   before: (100 − 0)·1 = 100
    //   after:  (100 − 50)·2 = 100 ✓
    const view: EditorViewState = { ...createDefaultView(), zoom: 1, panX: 0, panY: 0 };
    const next = zoomAtPoint(view, 2, [100, 50]);
    expect(next.zoom).toBe(2);
    expect(next.panX).toBeCloseTo(50, 12);
    expect(next.panY).toBeCloseTo(25, 12);
    expect((100 - view.panX) * view.zoom).toBeCloseTo(
      (100 - next.panX) * next.zoom,
      12,
    );
    expect((50 - view.panY) * view.zoom).toBeCloseTo(
      (50 - next.panY) * next.zoom,
      12,
    );
  });

  it("zooming OUT pins the point too", () => {
    const view: EditorViewState = { ...createDefaultView(), zoom: 2, panX: 10, panY: 10 };
    // (30 − 10)·2 = 40 before; after: (30 − pan')·1 = 40 → pan' = −10.
    const next = zoomAtPoint(view, 0.5, [30, 40]);
    expect(next.zoom).toBeCloseTo(1, 12);
    expect(next.panX).toBeCloseTo(-10, 12);
    expect((30 - view.panX) * view.zoom).toBeCloseTo(
      (30 - next.panX) * next.zoom,
      12,
    );
  });

  it("clamps at ZOOM_MAX / ZOOM_MIN", () => {
    const top: EditorViewState = { ...createDefaultView(), zoom: ZOOM_MAX };
    const clampedTop = zoomAtPoint(top, 2, [10, 10]);
    expect(clampedTop).toBe(top); // no change → same reference
    const bottom: EditorViewState = { ...createDefaultView(), zoom: ZOOM_MIN };
    expect(zoomAtPoint(bottom, 0.5, [10, 10])).toBe(bottom);
  });

  it("a clamped zoom still pins at the CLAMPED factor (no drift)", () => {
    // zoom 7, factor 2 → clamps to 8; pinning must use 8, not 2.
    const view: EditorViewState = { ...createDefaultView(), zoom: 7, panX: 0, panY: 0 };
    const next = zoomAtPoint(view, 2, [100, 0]);
    expect(next.zoom).toBe(8);
    expect((100 - view.panX) * view.zoom).toBeCloseTo(
      (100 - next.panX) * next.zoom,
      12,
    );
  });

  it("non-finite / invalid factor or point → the SAME view reference", () => {
    const view: EditorViewState = { ...createDefaultView(), zoom: 2, panX: 5, panY: 7 };
    expect(zoomAtPoint(view, 1, [10, 10])).toBe(view); // identity factor
    expect(zoomAtPoint(view, 0, [10, 10])).toBe(view);
    expect(zoomAtPoint(view, -1, [10, 10])).toBe(view);
    expect(zoomAtPoint(view, Number.NaN, [10, 10])).toBe(view);
    expect(zoomAtPoint(view, Number.POSITIVE_INFINITY, [10, 10])).toBe(view);
    expect(zoomAtPoint(view, 2, [Number.NaN, 10])).toBe(view);
    expect(zoomAtPoint(view, 2, [10, Number.POSITIVE_INFINITY])).toBe(view);
  });

  it("carries the other view fields through untouched", () => {
    const view: EditorViewState = { ...createDefaultView(), zoom: 1, panX: 0, panY: 0 };
    const next = zoomAtPoint(view, 2, [0, 0]);
    expect(next.showGrid).toBe(view.showGrid);
    expect(next.snapEnabled).toBe(view.snapEnabled);
    expect(next.gridSize).toBe(view.gridSize);
  });
});

// ---------------------------------------------------------------------------
// scaleAround — S3 additive seam (handle scale-anchor math, §3.5/§2.1.3)
// ---------------------------------------------------------------------------

describe("scaleAround (S3 — the select tool's handle scale anchor)", () => {
  it("fixes its center and scales both axes", () => {
    const m = scaleAround(10, 10, 2, 3);
    expectPoint(applyToPoint(m, 10, 10), 10, 10); // center fixed
    expectPoint(applyToPoint(m, 20, 10), 30, 10); // x: 10 + (20−10)·2
    expectPoint(applyToPoint(m, 10, 20), 10, 40); // y: 10 + (20−10)·3
    expectPoint(applyToPoint(m, 0, 0), -10, -20); // corner sweeps out
  });

  it("negative factors flip about the center; 1,1 is the identity", () => {
    const flip = scaleAround(0, 0, -1, 1);
    expectPoint(applyToPoint(flip, 5, 0), -5, 0);
    expectPoint(applyToPoint(flip, 0, 5), 0, 5);
    const identity = scaleAround(7, 3, 1, 1);
    expectPoint(applyToPoint(identity, 2, 9), 2, 9);
    expectPoint(applyToPoint(identity, 0, 0), 0, 0);
  });
});