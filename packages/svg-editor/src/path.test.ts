// path.ts tests — the §2.1.8 parse-to-commands seam (stage S2).
// Pure, offline, no DOM. Proof areas per §7-S2:
//   - tokenizer matrix (every command letter, absolute + relative, arc
//     flags, malformed → PathParseError)
//   - flattening against known shapes (the plan's Bézier-circle bbox vs
//     analytic check + arc/quad/cubic deviation bounds)
//   - pointInPath both fill rules (inside/outside/boundary)
// NOTE: `d`-verbatim round-trip is S4's serialization job — this module
// never touches the source string (model.test.ts pins verbatim storage).

import { describe, expect, it } from "vitest";
import {
  createDefaultStyle,
  IDENTITY_MATRIX,
  type PathShape,
} from "./model";
import {
  flattenPath,
  parsePath,
  PathParseError,
  pathLocalBox,
  pointInPath,
  type PathCommand,
} from "./path";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makePath(d: string, overrides: Partial<PathShape> = {}): PathShape {
  return {
    id: "p1",
    kind: "path",
    d,
    fillRule: "nonzero",
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  };
}

type Pt = readonly [number, number];

function cubicPoint(
  p0: Pt,
  p1: Pt,
  p2: Pt,
  p3: Pt,
  t: number,
): Pt {
  const u = 1 - t;
  const b0 = u * u * u;
  const b1 = 3 * u * u * t;
  const b2 = 3 * u * t * t;
  const b3 = t * t * t;
  return [
    b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
    b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
  ];
}

function quadPoint(p0: Pt, p1: Pt, p2: Pt, t: number): Pt {
  const u = 1 - t;
  return [
    u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
    u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
  ];
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0) {
    t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.min(Math.max(t, 0), 1);
  }
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Max distance from sampled true-curve points to the flattened polyline. */
function maxCurveDeviation(
  samples: readonly Pt[],
  flat: readonly Pt[],
): number {
  let max = 0;
  for (const [sx, sy] of samples) {
    let min = Number.POSITIVE_INFINITY;
    for (let i = 0; i + 1 < flat.length; i += 1) {
      const a = flat[i];
      const b = flat[i + 1];
      if (!a || !b) continue;
      min = Math.min(
        min,
        distToSegment(sx, sy, a[0], a[1], b[0], b[1]),
      );
    }
    if (flat.length === 1) {
      const a = flat[0];
      if (a) min = Math.hypot(sx - a[0], sy - a[1]);
    }
    max = Math.max(max, min);
  }
  return max;
}

// ---------------------------------------------------------------------------
// parsePath — the tokenizer matrix
// ---------------------------------------------------------------------------

describe("parsePath — tokenizer matrix", () => {
  it("M → a single moveTo", () => {
    expect(parsePath("M10 20")).toEqual([{ type: "moveTo", x: 10, y: 20 }]);
  });

  it("M + L absolute sequences", () => {
    expect(parsePath("M0 0 L10 0 L10 10")).toEqual([
      { type: "moveTo", x: 0, y: 0 },
      { type: "lineTo", x: 10, y: 0 },
      { type: "lineTo", x: 10, y: 10 },
    ]);
  });

  it("implicit lineto after M (SVG spec: extra pairs are L)", () => {
    expect(parsePath("M0 0 10 10 20 5")).toEqual([
      { type: "moveTo", x: 0, y: 0 },
      { type: "lineTo", x: 10, y: 10 },
      { type: "lineTo", x: 20, y: 5 },
    ]);
  });

  it("relative l accumulates onto the current point", () => {
    expect(parsePath("M10 10 l5 5")).toEqual([
      { type: "moveTo", x: 10, y: 10 },
      { type: "lineTo", x: 15, y: 15 },
    ]);
  });

  it("a LEADING relative m is absolute (SVG 2), later pairs relative", () => {
    expect(parsePath("m10 10 5 5")).toEqual([
      { type: "moveTo", x: 10, y: 10 },
      { type: "lineTo", x: 15, y: 15 },
    ]);
  });

  it("H/h/V/v fold into lineTo with the correct axis held", () => {
    expect(parsePath("M20 20 H50 V30 h10 v10")).toEqual([
      { type: "moveTo", x: 20, y: 20 },
      { type: "lineTo", x: 50, y: 20 },
      { type: "lineTo", x: 50, y: 30 },
      { type: "lineTo", x: 60, y: 30 },
      { type: "lineTo", x: 60, y: 40 },
    ]);
  });

  it("C absolute and relative carry all six numbers", () => {
    expect(parsePath("M0 0 C10 0 10 10 20 10")).toEqual([
      { type: "moveTo", x: 0, y: 0 },
      { type: "curveTo", x1: 10, y1: 0, x2: 10, y2: 10, x: 20, y: 10 },
    ]);
    // Relative from a non-origin current point.
    expect(parsePath("M5 5 c10 0 10 10 20 10")).toEqual([
      { type: "moveTo", x: 5, y: 5 },
      { type: "curveTo", x1: 15, y1: 5, x2: 15, y2: 15, x: 25, y: 15 },
    ]);
  });

  it("S reflects the previous cubic's 2nd control about the current point", () => {
    const cmds = parsePath(
      "M10 10 C20 20 40 20 50 10 S80 5 90 10",
    );
    expect(cmds[1]).toEqual({
      type: "curveTo",
      x1: 20,
      y1: 20,
      x2: 40,
      y2: 20,
      x: 50,
      y: 10,
    });
    // Reflection of (40, 20) about (50, 10) = (60, 0).
    expect(cmds[2]).toEqual({
      type: "curveTo",
      x1: 60,
      y1: 0,
      x2: 80,
      y2: 5,
      x: 90,
      y: 10,
    });
  });

  it("S without a previous cubic → first control = current point", () => {
    const cmds = parsePath("M10 10 S20 20 30 10");
    expect(cmds[1]).toEqual({
      type: "curveTo",
      x1: 10,
      y1: 10,
      x2: 20,
      y2: 20,
      x: 30,
      y: 10,
    });
  });

  it("Q + T reflect the quadratic control", () => {
    const cmds = parsePath("M0 0 Q10 20 20 0 T40 0");
    expect(cmds[1]).toEqual({
      type: "quadTo",
      x1: 10,
      y1: 20,
      x: 20,
      y: 0,
    });
    // Reflection of (10, 20) about (20, 0) = (30, -20).
    expect(cmds[2]).toEqual({
      type: "quadTo",
      x1: 30,
      y1: -20,
      x: 40,
      y: 0,
    });
  });

  it("T without a previous quad → control = current point", () => {
    const cmds = parsePath("M0 0 T20 0");
    expect(cmds[1]).toEqual({ type: "quadTo", x1: 0, y1: 0, x: 20, y: 0 });
  });

  it("A parses rx ry rotation flags endpoint (absolute + relative)", () => {
    expect(parsePath("M0 0 A50 50 0 0 1 50 50")).toEqual([
      { type: "moveTo", x: 0, y: 0 },
      {
        type: "arcTo",
        rx: 50,
        ry: 50,
        xAxisRotation: 0,
        largeArcFlag: 0,
        sweepFlag: 1,
        x: 50,
        y: 50,
      },
    ]);
    expect(parsePath("M10 10 a50 50 0 1 0 -50 50")).toEqual([
      { type: "moveTo", x: 10, y: 10 },
      {
        type: "arcTo",
        rx: 50,
        ry: 50,
        xAxisRotation: 0,
        largeArcFlag: 1,
        sweepFlag: 0,
        x: -40,
        y: 60,
      },
    ]);
  });

  it("arc flags need no separators (packed 01 / 10)", () => {
    const packed = parsePath("M0 0 A50 50 0 01 50 50");
    expect(packed[1]).toMatchObject({ largeArcFlag: 0, sweepFlag: 1 });
    const packed2 = parsePath("M0 0 A50 50 0 10 50 50");
    expect(packed2[1]).toMatchObject({ largeArcFlag: 1, sweepFlag: 0 });
  });

  it("Z closes; the current point returns to the subpath start", () => {
    const cmds = parsePath("M0 0 L10 0 L10 10 Z l5 0");
    expect(cmds[3]).toEqual({ type: "closePath" });
    // The relative l measures from (0, 0) again.
    expect(cmds[4]).toEqual({ type: "lineTo", x: 5, y: 0 });
  });

  it("lenient number grammar: .5, 5., exponents, signs as separators", () => {
    expect(parsePath("M.5 5.")).toEqual([{ type: "moveTo", x: 0.5, y: 5 }]);
    expect(parsePath("M1e2 2E-1")).toEqual([
      { type: "moveTo", x: 100, y: 0.2 },
    ]);
    expect(parsePath("M1-1 2+3")).toEqual([
      { type: "moveTo", x: 1, y: -1 },
      { type: "lineTo", x: 2, y: 3 },
    ]);
  });

  it("commas and whitespace are interchangeable separators", () => {
    const a = parsePath("M0,0 L10,10");
    const b = parsePath("M 0 0 L 10 10");
    expect(a).toEqual(b);
  });

  it("empty / whitespace-only d → empty command list", () => {
    expect(parsePath("")).toEqual([]);
    expect(parsePath("   \n\t ")).toEqual([]);
  });

  it("a leading non-moveto drawing command is accepted (implicit (0,0))", () => {
    expect(parsePath("L10 10")).toEqual([{ type: "lineTo", x: 10, y: 10 }]);
  });

  it("command repetitions (multi-pair L, multi-triple C)", () => {
    expect(parsePath("M0 0 L10 10 20 20")).toHaveLength(3);
    const cs = parsePath("M0 0 C10 0 10 10 20 10 C30 10 30 0 40 0");
    expect(cs.filter((c) => c.type === "curveTo")).toHaveLength(2);
  });

  it("multiple subpaths", () => {
    expect(parsePath("M0 0 L1 1 M5 5 L6 6")).toEqual([
      { type: "moveTo", x: 0, y: 0 },
      { type: "lineTo", x: 1, y: 1 },
      { type: "moveTo", x: 5, y: 5 },
      { type: "lineTo", x: 6, y: 6 },
    ]);
  });
});

describe("parsePath — malformed input → typed PathParseError", () => {
  const bad: readonly [string, string][] = [
    ["M", "truncated moveto"],
    ["M10", "missing y"],
    ["X10 10", "unknown command letter"],
    ["M10 10 Q", "truncated quad"],
    ["M0 0 A50 50 0 2 0 10 10", "arc flag 2"],
    ["M0 0 A-5 5 0 0 1 10 10", "negative arc radius"],
    ["M0 0 A50 50 0 0 1 abc", "non-number argument"],
    ["M10 10 L", "truncated lineto"],
  ];

  for (const [d, label] of bad) {
    it(`throws for: ${label}`, () => {
      let err: unknown = null;
      try {
        parsePath(d);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(PathParseError);
      const perr = err as PathParseError;
      expect(typeof perr.position).toBe("number");
      expect(perr.position).toBeGreaterThanOrEqual(0);
      expect(perr.position).toBeLessThanOrEqual(d.length);
    });
  }
});

// ---------------------------------------------------------------------------
// flattenPath — adaptive subdivision to epsilon
// ---------------------------------------------------------------------------

describe("flattenPath", () => {
  it("lines flatten exactly (no subdivision needed)", () => {
    expect(flattenPath(parsePath("M0 0 L10 0 L10 10 Z"))).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 0],
    ]);
  });

  it("closePath at the start point is a no-op; bare Z flattens to nothing", () => {
    expect(flattenPath(parsePath("M0 0 Z"))).toEqual([[0, 0]]);
    expect(flattenPath(parsePath("Z"))).toEqual([]);
  });

  it("subpaths concatenate into the flat point list", () => {
    expect(flattenPath(parsePath("M0 0 L1 1 M5 5 L6 6"))).toEqual([
      [0, 0],
      [1, 1],
      [5, 5],
      [6, 6],
    ]);
  });

  it("empty command list → empty point list", () => {
    expect(flattenPath([])).toEqual([]);
  });

  it("a leading non-moveto starts at the implicit (0,0)", () => {
    expect(flattenPath(parsePath("L10 10"))).toEqual([
      [0, 0],
      [10, 10],
    ]);
  });

  it("cubic: endpoints exact, interior deviation within the epsilon budget", () => {
    const flat = flattenPath(parsePath("M0 0 C0 10 10 10 10 0"));
    expect(flat[0]).toEqual([0, 0]);
    const last = flat[flat.length - 1];
    expect(last).toEqual([10, 0]);
    expect(flat.length).toBeGreaterThan(2);
    // True-curve samples at 200 t values must stay close to the polyline.
    const samples: Pt[] = [];
    for (let i = 0; i <= 200; i += 1) {
      samples.push(
        cubicPoint([0, 0], [0, 10], [10, 10], [10, 0], i / 200),
      );
    }
    expect(maxCurveDeviation(samples, flat)).toBeLessThan(0.5);
  });

  it("quad: endpoints exact, curve midpoint approached", () => {
    const flat = flattenPath(parsePath("M0 0 Q5 10 10 0"));
    expect(flat[0]).toEqual([0, 0]);
    expect(flat[flat.length - 1]).toEqual([10, 0]);
    // B(0.5) = (5, 5) exactly on the true curve.
    expect(maxCurveDeviation([quadPoint([0, 0], [5, 10], [10, 0], 0.5)], flat)).toBeLessThan(0.3);
  });

  it("THE PLAN'S TEST: a Bézier-approximated circle's bbox within epsilon of the analytic one", () => {
    // r=100 circle, 4 cubic arcs, κ = 0.5522847498 (classic approximation).
    const k = 55.228;
    const d =
      `M100 0 C100 ${k} ${k} 100 0 100 ` +
      `C-${k} 100 -100 ${k} -100 0 ` +
      `C-100 -${k} -${k} -100 0 -100 ` +
      `C${k} -100 100 -${k} 100 0 Z`;
    const flat = flattenPath(parsePath(d));
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const [x, y] of flat) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    // Analytic bbox: [-100, 100]². Chords cut inside; flattening ε=0.25 and
    // the κ approximation error (~0.03) keep us well inside 0.5.
    expect(minX).toBeGreaterThan(-100.5);
    expect(minX).toBeLessThan(-99.5);
    expect(minY).toBeGreaterThan(-100.5);
    expect(minY).toBeLessThan(-99.5);
    expect(maxX).toBeGreaterThan(99.5);
    expect(maxX).toBeLessThan(100.5);
    expect(maxY).toBeGreaterThan(99.5);
    expect(maxY).toBeLessThan(100.5);
  });

  it("arc: endpoints exact, every point on the circle, sweep side determined", () => {
    // Semicircle (0,0) → (100,0), r=50: center (50, 0), sweep=1 bulges to y<0.
    const flat = flattenPath(parsePath("M0 0 A50 50 0 0 1 100 0"));
    expect(flat[0]).toEqual([0, 0]);
    const last = flat[flat.length - 1];
    if (!last) throw new Error("test setup: flattened arc must not be empty");
    // Endpoint carries arc-math float noise (~1e-14), so compare loosely.
    expect(last[0] ?? 0).toBeCloseTo(100, 9);
    expect(last[1] ?? 0).toBeCloseTo(0, 9);
    expect(flat.length).toBeGreaterThan(2);
    for (const [x, y] of flat) {
      const dist = Math.hypot(x - 50, y - 0);
      expect(Math.abs(dist - 50)).toBeLessThan(0.5);
    }
    let maxY = Number.NEGATIVE_INFINITY;
    for (const [, y] of flat) maxY = Math.max(maxY, y);
    expect(maxY).toBeLessThan(0.5); // no downward bulge
    let minY = Number.POSITIVE_INFINITY;
    for (const [, y] of flat) minY = Math.min(minY, y);
    expect(minY).toBeLessThan(-49.5); // reaches the top of the circle
  });

  it("arc with out-of-range radii scales up per spec (F.6.2)", () => {
    // r=10 with endpoints 100 apart → Λ=25 → radii scale to 50 (semicircle).
    const flat = flattenPath(parsePath("M0 0 A10 10 0 0 1 100 0"));
    for (const [x, y] of flat) {
      const dist = Math.hypot(x - 50, y);
      expect(Math.abs(dist - 50)).toBeLessThan(0.5);
    }
  });

  it("zero-radius arc is a straight line (spec)", () => {
    expect(flattenPath(parsePath("M0 0 A0 50 0 0 1 100 0"))).toEqual([
      [0, 0],
      [100, 0],
    ]);
  });

  it("a tighter epsilon subdivides finer", () => {
    const coarse = flattenPath(parsePath("M0 0 C0 10 10 10 10 0"), 1);
    const fine = flattenPath(parsePath("M0 0 C0 10 10 10 10 0"), 0.01);
    expect(fine.length).toBeGreaterThan(coarse.length);
  });
});

// ---------------------------------------------------------------------------
// pointInPath — nonzero winding / evenodd parity
// ---------------------------------------------------------------------------

describe("pointInPath — fill rules", () => {
  const square = "M0 0 L10 0 L10 10 L0 10 Z";

  it("nonzero: inside / outside a simple square", () => {
    const cmds = parsePath(square);
    expect(pointInPath([5, 5], cmds, "nonzero")).toBe(true);
    expect(pointInPath([15, 5], cmds, "nonzero")).toBe(false);
    expect(pointInPath([-1, -1], cmds, "nonzero")).toBe(false);
  });

  it("evenodd: inside / outside the same square", () => {
    const cmds = parsePath(square);
    expect(pointInPath([5, 5], cmds, "evenodd")).toBe(true);
    expect(pointInPath([15, 5], cmds, "evenodd")).toBe(false);
  });

  it("evenodd hole: same-wound inner contour → hole under evenodd, FILLED under nonzero", () => {
    const d =
      "M0 0 L100 0 L100 100 L0 100 Z " +
      "M25 25 L75 25 L75 75 L25 75 Z";
    const cmds = parsePath(d);
    // Inner contour wound the SAME way: windings add (+2) under nonzero.
    expect(pointInPath([50, 50], cmds, "nonzero")).toBe(true);
    // Under evenodd the crossing parity is 2 → outside → the hole.
    expect(pointInPath([50, 50], cmds, "evenodd")).toBe(false);
    // The ring itself is inside under both rules.
    expect(pointInPath([10, 10], cmds, "nonzero")).toBe(true);
    expect(pointInPath([10, 10], cmds, "evenodd")).toBe(true);
  });

  it("nonzero hole: opposite-wound inner contour cancels the winding", () => {
    const d =
      "M0 0 L100 0 L100 100 L0 100 Z " +
      "M25 25 L25 75 L75 75 L75 25 Z";
    const cmds = parsePath(d);
    expect(pointInPath([50, 50], cmds, "nonzero")).toBe(false); // +1 −1 = 0 → hole
    expect(pointInPath([10, 10], cmds, "nonzero")).toBe(true);
    expect(pointInPath([50, 50], cmds, "evenodd")).toBe(false); // parity 2 → hole too
  });

  it("an OPEN subpath is implicitly closed for fill (SVG fill semantics)", () => {
    // No Z — but filling closes the contour, so the interior counts.
    const cmds = parsePath("M0 0 L10 0 L10 10");
    expect(pointInPath([5, 5], cmds, "nonzero")).toBe(true);
    expect(pointInPath([15, 5], cmds, "nonzero")).toBe(false);
  });

  it("boundary points resolve deterministically (half-open convention)", () => {
    // Recorded convention: the crossing test is half-open, so an edge point
    // lands inside on one side and outside on the other — pinned here so a
    // future change to the test is a deliberate, visible decision.
    const cmds = parsePath(square);
    expect(pointInPath([0, 5], cmds, "nonzero")).toBe(true); // left edge → in
    expect(pointInPath([10, 5], cmds, "nonzero")).toBe(false); // right edge → out
  });

  it("three nested squares: evenodd parity alternates rings", () => {
    const d =
      "M0 0 L100 0 L100 100 L0 100 Z " +
      "M20 20 L80 20 L80 80 L20 80 Z " +
      "M40 40 L60 40 L60 60 L40 60 Z";
    const cmds = parsePath(d);
    // Rightward ray from (50,50) crosses all three right edges (x=100, 80,
    // 60 — the y=50 line is within every square's y-span) → 3 → odd → in.
    expect(pointInPath([50, 50], cmds, "evenodd")).toBe(true);
    // From (30,30): outer (x=100) and middle (x=80) right edges cross the
    // y=30 line; the inner square spans y 40..60 → no crossing → 2 → out.
    expect(pointInPath([30, 30], cmds, "evenodd")).toBe(false);
    // From (10,10): only the outer right edge crosses → 1 → odd → in.
    expect(pointInPath([10, 10], cmds, "evenodd")).toBe(true);
  });

  it("integration: parse → flatten → contain for a real-world-ish path", () => {
    const cmds = parsePath("M10 10 h80 v80 h-80 Z m20 20 h40 v40 h-40 Z");
    expect(pointInPath([50, 50], cmds, "evenodd")).toBe(false); // inside the hole
    expect(pointInPath([15, 15], cmds, "evenodd")).toBe(true); // inside the ring
  });
});

// ---------------------------------------------------------------------------
// pathLocalBox — the local AABB of the flattened path
// ---------------------------------------------------------------------------

describe("pathLocalBox", () => {
  it("box of a simple square path", () => {
    expect(pathLocalBox(makePath("M0 0 L10 0 L10 5 Z"))).toEqual({
      x: 0,
      y: 0,
      width: 10,
      height: 5,
    });
  });

  it("box spans negative coordinates", () => {
    expect(pathLocalBox(makePath("M-10 -10 L0 0"))).toEqual({
      x: -10,
      y: -10,
      width: 10,
      height: 10,
    });
  });

  it("Bézier circle box within 0.5 of the analytic [-100,100]²", () => {
    const k = 55.228;
    const d =
      `M100 0 C100 ${k} ${k} 100 0 100 ` +
      `C-${k} 100 -100 ${k} -100 0 ` +
      `C-100 -${k} -${k} -100 0 -100 ` +
      `C${k} -100 100 -${k} 100 0 Z`;
    const box = pathLocalBox(makePath(d));
    expect(box.x).toBeGreaterThan(-100.5);
    expect(box.x).toBeLessThan(-99.5);
    expect(box.y).toBeGreaterThan(-100.5);
    expect(box.y).toBeLessThan(-99.5);
    expect(box.width).toBeGreaterThan(199);
    expect(box.width).toBeLessThan(201);
    expect(box.height).toBeGreaterThan(199);
    expect(box.height).toBeLessThan(201);
  });

  it("defensive: a malformed d yields a zero-area box, never a throw", () => {
    expect(pathLocalBox(makePath("M garbage"))).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
  });

  it("defensive: an empty d yields a zero-area box", () => {
    expect(pathLocalBox(makePath(""))).toEqual({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
  });
});