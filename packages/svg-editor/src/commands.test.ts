// Durable unit tests for the S1 command reducers (step 6.8; plan §3.6 +
// the P2 §2.1 command designs). Pure TS, node env, offline — `applyCommand`
// is exercised WITHOUT any store, exactly as §3.6 intends.
//
// Immutability is proven structurally: every input document is DEEP-FROZEN
// first — a reducer that mutates its input would throw (ESM strict mode),
// so a green run is the proof.
//
// The rotation/translation matrix helpers below mirror the composition math
// that lands in the core's geometry.ts in stage S2; here they only exist to
// prove `transform-shapes` carries and stores matrices faithfully (the S1
// scope is the command seam, not the geometry library).
import { describe, expect, it } from "vitest";

import { applyCommand } from "./commands";
import {
  CANVAS_MAX_SIZE,
  CANVAS_MIN_SIZE,
  IDENTITY_MATRIX,
  createDefaultDocument,
  createDefaultStyle,
  type EllipseShape,
  type EditorDocument,
  type LineShape,
  type Matrix6,
  type PathShape,
  type PolygonShape,
  type PolylineShape,
  type RectShape,
  type Shape,
} from "./model";

// ---------------------------------------------------------------------------
// Local pure matrix helpers (test-side only; S2 owns the production versions)
// ---------------------------------------------------------------------------

function translate(tx: number, ty: number): Matrix6 {
  return [1, 0, 0, 1, tx, ty];
}

function rotateDeg(deg: number): Matrix6 {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cos, sin, -sin, cos, 0, 0];
}

/** SVG composition: the product applies `b` first, then `a` (transform-list order). */
function mul(a: Matrix6, b: Matrix6): Matrix6 {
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

function applyToPoint(
  m: Matrix6,
  x: number,
  y: number,
): readonly [number, number] {
  const [a, b, c, d, e, f] = m;
  return [a * x + c * y + e, b * x + d * y + f];
}

/** Rotation by `deg` around an arbitrary center — T(c)·R·T(−c). */
function rotationAround(cx: number, cy: number, deg: number): Matrix6 {
  return mul(translate(cx, cy), mul(rotateDeg(deg), translate(-cx, -cy)));
}

// ---------------------------------------------------------------------------
// Shape builders + immutability helper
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

function makeEllipse(id: string): EllipseShape {
  return {
    id,
    kind: "ellipse",
    cx: 0,
    cy: 0,
    rx: 5,
    ry: 5,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  };
}

function makeLine(id: string): LineShape {
  return {
    id,
    kind: "line",
    x1: 0,
    y1: 0,
    x2: 1,
    y2: 1,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  };
}

function makePath(id: string): PathShape {
  return {
    id,
    kind: "path",
    d: "M 0 0 L 1 1",
    fillRule: "nonzero",
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  };
}

function makePolyline(id: string): PolylineShape {
  return {
    id,
    kind: "polyline",
    points: [
      [0, 0],
      [1, 1],
    ],
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  };
}

function makePolygon(id: string): PolygonShape {
  return {
    id,
    kind: "polygon",
    points: [
      [0, 0],
      [1, 0],
      [1, 1],
    ],
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  };
}

function docWith(...shapes: Shape[]): EditorDocument {
  return { canvas: { width: 800, height: 600 }, shapes };
}

/** Deep-freeze an input so ANY mutation by a reducer throws (strict mode). */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const nested of Object.values(value)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}

function run(doc: EditorDocument, ...cmds: Parameters<typeof applyCommand>[1][]) {
  return cmds.reduce(
    (d, cmd) => applyCommand(deepFreeze(d), cmd),
    deepFreeze(doc),
  );
}

// ---------------------------------------------------------------------------

describe("applyCommand — add-shape", () => {
  it("appends the shape at the end (top of the z-order) and never mutates the input", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, { type: "add-shape", shape: makeRect("s2") });
    expect(next).not.toBe(doc);
    expect(next.shapes).toHaveLength(2);
    expect(next.shapes[1]?.id).toBe("s2");
    // The original document kept exactly its old content (deep-frozen input
    // proves no in-place mutation happened anywhere along the way).
    expect(doc.shapes).toHaveLength(1);
  });

  it("refuses a duplicate id — same document reference back (no corruption)", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, { type: "add-shape", shape: makeRect("s1") });
    expect(next).toBe(doc);
  });
});

describe("applyCommand — add-shapes (TODO 6.14d: the atomic batch append)", () => {
  it("appends every shape in order, on top of the existing z-order", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(
      doc,
      { type: "add-shapes", shapes: [makeRect("s2"), makeRect("s3")] },
    );
    expect(next).not.toBe(doc);
    expect(next.shapes.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    // Structural sharing: the untouched shape keeps its reference.
    expect(next.shapes[0]).toBe(doc.shapes[0]);
    // The deep-frozen input proves no in-place mutation happened.
    expect(doc.shapes).toHaveLength(1);
  });

  it("empty batch → same document reference (no empty undo entries)", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, { type: "add-shapes", shapes: [] });
    expect(next).toBe(doc);
  });

  it("an id colliding with the document rejects the WHOLE batch (all-or-nothing)", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(
      doc,
      { type: "add-shapes", shapes: [makeRect("s2"), makeRect("s1")] },
    );
    expect(next).toBe(doc);
  });

  it("a duplicate id WITHIN the batch rejects the whole command", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(
      doc,
      { type: "add-shapes", shapes: [makeRect("s2"), makeRect("s2")] },
    );
    expect(next).toBe(doc);
  });
});

describe("applyCommand — update-shape-geometry (the §2.1.7 numeric-fields seam)", () => {
  it("patches rect x/y/width/height", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, {
      type: "update-shape-geometry",
      id: "s1",
      geometry: { x: 5, width: 20 },
    });
    const rect = next.shapes[0];
    expect(rect?.kind === "rect" && [rect.x, rect.y, rect.width, rect.height]).toEqual([5, 0, 20, 10]);
  });

  it("patches ellipse cx/cy/rx/ry", () => {
    const doc = docWith(makeEllipse("s1"));
    const next = run(doc, {
      type: "update-shape-geometry",
      id: "s1",
      geometry: { cx: 3, ry: 9 },
    });
    const e = next.shapes[0];
    expect(e?.kind === "ellipse" && [e.cx, e.cy, e.rx, e.ry]).toEqual([3, 0, 5, 9]);
  });

  it("patches line endpoints", () => {
    const doc = docWith(makeLine("s1"));
    const next = run(doc, {
      type: "update-shape-geometry",
      id: "s1",
      geometry: { x2: 8, y2: 12 },
    });
    const l = next.shapes[0];
    expect(l?.kind === "line" && [l.x1, l.y1, l.x2, l.y2]).toEqual([0, 0, 8, 12]);
  });

  it("patches path d VERBATIM and fillRule (§2.1.8 — string identity)", () => {
    const doc = docWith(makePath("s1"));
    const d = "M 0 0  q 5 10 , 10 0 z";
    const next = run(doc, {
      type: "update-shape-geometry",
      id: "s1",
      geometry: { d, fillRule: "evenodd" },
    });
    const p = next.shapes[0];
    expect(p?.kind === "path" && p.d).toBe(d);
    expect(p?.kind === "path" && p.fillRule).toBe("evenodd");
  });

  it("replaces polyline/polygon points wholesale", () => {
    const doc = docWith(makePolyline("s1"), makePolygon("s2"));
    const points = [
      [1, 2],
      [3, 4],
    ] as const;
    const next = run(
      doc,
      { type: "update-shape-geometry", id: "s1", geometry: { points } },
      { type: "update-shape-geometry", id: "s2", geometry: { points } },
    );
    expect(next.shapes[0]?.kind === "polyline" && next.shapes[0].points).toEqual(points);
    expect(next.shapes[1]?.kind === "polygon" && next.shapes[1].points).toEqual(points);
  });

  it("unknown id → same document reference (all-or-nothing)", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, {
      type: "update-shape-geometry",
      id: "nope",
      geometry: { x: 99 },
    });
    expect(next).toBe(doc);
  });

  it("ignores keys the target kind does not carry (kind-confused patches can't inject fields)", () => {
    const doc = docWith(makeRect("s1"));
    // A rect has no `cx`; the patch must be a no-op, not an injection.
    const next = run(doc, {
      type: "update-shape-geometry",
      id: "s1",
      geometry: { cx: 3 },
    });
    expect(next).toBe(doc);
    expect(next.shapes[0]).toEqual(makeRect("s1"));
  });

  it("identical values → same document reference (no empty undo entries)", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, {
      type: "update-shape-geometry",
      id: "s1",
      geometry: { x: 0 }, // rect x is already 0
    });
    expect(next).toBe(doc);
  });

  it("undefined patch values are skipped", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, {
      type: "update-shape-geometry",
      id: "s1",
      geometry: { x: undefined, y: 4 },
    });
    const rect = next.shapes[0];
    expect(rect?.kind === "rect" && [rect.x, rect.y]).toEqual([0, 4]);
  });
});

describe("applyCommand — transform-shapes (P2 §2.1.3: multi-selection, atomic, rotation-correct)", () => {
  it("moves the WHOLE selection in one call; untouched shapes keep their references", () => {
    const doc = docWith(makeRect("s1"), makeEllipse("s2"), makeLine("s3"));
    const frozenEllipse = doc.shapes[1];
    const next = run(doc, {
      type: "transform-shapes",
      changes: [
        { id: "s1", matrix: translate(5, 7) },
        { id: "s3", matrix: translate(-2, 3) },
      ],
    });
    expect(next.shapes[0]?.transform).toEqual(translate(5, 7));
    expect(next.shapes[2]?.transform).toEqual(translate(-2, 3));
    // Structural sharing: the untouched shape is the SAME object.
    expect(next.shapes[1]).toBe(frozenEllipse);
  });

  it("is all-or-nothing: one unknown id rejects the entire command", () => {
    const doc = docWith(makeRect("s1"), makeRect("s2"));
    const next = run(doc, {
      type: "transform-shapes",
      changes: [
        { id: "s1", matrix: translate(5, 7) },
        { id: "ghost", matrix: translate(1, 1) },
      ],
    });
    expect(next).toBe(doc); // s1's valid move was NOT partially applied
    expect(next.shapes[0]?.transform).toEqual(IDENTITY_MATRIX);
  });

  it("every matrix identical to current → same document reference", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, {
      type: "transform-shapes",
      changes: [{ id: "s1", matrix: [1, 0, 0, 1, 0, 0] }],
    });
    expect(next).toBe(doc);
  });

  it("empty changes → same document reference", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, { type: "transform-shapes", changes: [] });
    expect(next).toBe(doc);
  });

  it("stores a TRUE rotation: 90° around the rect center maps corners as the math says", () => {
    // rect 0,0 → 20,10; center (10, 5). Rotate 90° around the center.
    const doc = docWith(makeRect("s1", { width: 20, height: 10 }));
    const matrix = rotationAround(10, 5, 90);
    const next = run(doc, {
      type: "transform-shapes",
      changes: [{ id: "s1", matrix }],
    });
    const stored = next.shapes[0]?.transform;
    expect(stored).toBeDefined();
    // The command carried the composed rotation matrix faithfully…
    for (let i = 0; i < 6; i += 1) {
      expect(stored?.[i]).toBeCloseTo(matrix[i] as number, 12);
    }
    // …and it IS a rotation, not a translation or scale: the center is the
    // fixed point, and the (0,0) corner lands at (15, −5) (90° CCW in screen
    // coords: x'=cx+(cy−y), y'=cy+(x−cx) for 90°).
    const [fx, fy] = applyToPoint(stored as Matrix6, 10, 5);
    expect(fx).toBeCloseTo(10, 9);
    expect(fy).toBeCloseTo(5, 9);
    const [cx, cy] = applyToPoint(stored as Matrix6, 0, 0);
    expect(cx).toBeCloseTo(15, 9);
    expect(cy).toBeCloseTo(-5, 9);
  });

  it("a second rotation composes on top of the first (transforms stay matrices, not baked geometry)", () => {
    const doc = docWith(makeRect("s1", { width: 20, height: 10 }));
    const first = rotationAround(10, 5, 90);
    const second = rotationAround(10, 5, 45);
    const once = run(doc, { type: "transform-shapes", changes: [{ id: "s1", matrix: first }] });
    const twice = run(once, { type: "transform-shapes", changes: [{ id: "s1", matrix: second }] });
    // Composition order per SVG transform lists: the NEW matrix replaces the
    // old one wholesale (the tool composes — §3.5 — the bus stores).
    expect(twice.shapes[0]?.transform).toEqual(second);
    // Point math through both stages agrees with the composed single matrix.
    const [x1, y1] = applyToPoint(first, 20, 10);
    const [x2, y2] = applyToPoint(second, x1, y1);
    const [x3, y3] = applyToPoint(mul(second, first), 20, 10);
    expect(x2).toBeCloseTo(x3, 9);
    expect(y2).toBeCloseTo(y3, 9);
  });
});

describe("applyCommand — reset-rotation (TODO 6.14b)", () => {
  /** The rotation angle (degrees) a matrix encodes — the test-side mirror
   *  of the user-observable "rotation reads 0" requirement. */
  function angleDegOf(m: Matrix6): number {
    return (Math.atan2(m[1], m[0]) * 180) / Math.PI;
  }

  it("zeroes the target's rotation and keeps it in place", () => {
    // rect 0,0 → 20,10 (center 10,5) rotated 90° about its center.
    const doc = docWith(
      makeRect("s1", { width: 20, height: 10, transform: rotationAround(10, 5, 90) }),
    );
    const next = run(doc, { type: "reset-rotation", ids: ["s1"] });
    const m = next.shapes[0]?.transform;
    expect(m).toBeDefined();
    expect(angleDegOf(m as Matrix6)).toBeCloseTo(0, 9);
    // In place: the rotation was about the shape's own center, so the
    // reset matrix IS the identity (up to trig noise).
    for (let i = 0; i < 6; i += 1) {
      expect(m?.[i]).toBeCloseTo(IDENTITY_MATRIX[i] as number, 9);
    }
  });

  it("a shape rotated about an EXTERNAL pivot is un-rotated in place too", () => {
    // rotateDeg(90) about the origin — the shape moved away from its base
    // box; the reset must keep its world placement, minus the rotation.
    const doc = docWith(makeRect("s1", { width: 20, height: 10, transform: rotateDeg(90) }));
    const cornersOf = (m: Matrix6): readonly (readonly [number, number])[] => [
      applyToPoint(m, 0, 0),
      applyToPoint(m, 20, 0),
      applyToPoint(m, 20, 10),
      applyToPoint(m, 0, 10),
    ];
    const before = cornersOf(doc.shapes[0]?.transform ?? IDENTITY_MATRIX);
    const next = run(doc, { type: "reset-rotation", ids: ["s1"] });
    const m = next.shapes[0]?.transform;
    expect(m).toBeDefined();
    expect(angleDegOf(m as Matrix6)).toBeCloseTo(0, 9);
    const after = cornersOf(m as Matrix6);
    // The world-box center is the pivot — it stands still.
    const centerOf = (cs: readonly (readonly [number, number])[]): readonly [number, number] => {
      const xs = cs.map((c) => c[0]);
      const ys = cs.map((c) => c[1]);
      return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
    };
    const [bx, by] = centerOf(before);
    const [ax, ay] = centerOf(after);
    expect(ax).toBeCloseTo(bx, 9);
    expect(ay).toBeCloseTo(by, 9);
  });

  it("is all-or-nothing: one unknown id rejects the entire command", () => {
    const doc = docWith(
      makeRect("s1", { transform: rotationAround(5, 5, 45) }),
      makeRect("s2"),
    );
    const next = run(doc, { type: "reset-rotation", ids: ["s1", "ghost"] });
    expect(next).toBe(doc); // s1's valid reset was NOT partially applied
    expect(angleDegOf(next.shapes[0]?.transform ?? IDENTITY_MATRIX)).toBeCloseTo(45, 9);
  });

  it("rotation-free targets → same document reference (no empty undo entries)", () => {
    const doc = docWith(makeRect("s1"), makeRect("s2", { transform: translate(3, 4) }));
    expect(run(doc, { type: "reset-rotation", ids: ["s1"] })).toBe(doc);
    expect(run(doc, { type: "reset-rotation", ids: ["s1", "s2"] })).toBe(doc);
  });

  it("empty ids → same document reference", () => {
    const doc = docWith(makeRect("s1", { transform: rotationAround(5, 5, 45) }));
    expect(run(doc, { type: "reset-rotation", ids: [] })).toBe(doc);
  });

  it("untouched shapes keep their references (structural sharing)", () => {
    const doc = docWith(
      makeRect("s1", { transform: rotationAround(5, 5, 45) }),
      makeRect("s2"),
    );
    const frozen = doc.shapes[1];
    const next = run(doc, { type: "reset-rotation", ids: ["s1"] });
    expect(next.shapes[1]).toBe(frozen);
  });
});

describe("applyCommand — set-style (P2 §2.1.6: opacity rides the existing command)", () => {
  it("patches fill/stroke/width AND both opacity fields across multiple ids", () => {
    const doc = docWith(makeRect("s1"), makeRect("s2"), makeRect("s3"));
    const next = run(doc, {
      type: "set-style",
      ids: ["s1", "s3"],
      patch: { fill: "#123456", fillOpacity: 0.5, strokeOpacity: 0.25 },
    });
    for (const idx of [0, 2]) {
      const style = next.shapes[idx]?.style;
      expect(style?.fill).toBe("#123456");
      expect(style?.fillOpacity).toBe(0.5);
      expect(style?.strokeOpacity).toBe(0.25);
    }
    expect(next.shapes[1]?.style).toEqual(makeRect("s2").style); // untouched
  });

  it("is all-or-nothing on ids: one unknown id rejects the whole patch", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, {
      type: "set-style",
      ids: ["s1", "ghost"],
      patch: { fill: "#ff0000" },
    });
    expect(next).toBe(doc);
    expect(next.shapes[0]?.style.fill).toBe("#000000");
  });

  it("identical values → same document reference (no empty undo entries)", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, {
      type: "set-style",
      ids: ["s1"],
      patch: { fill: "#000000" }, // already the default
    });
    expect(next).toBe(doc);
  });

  it("empty ids → same document reference", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, { type: "set-style", ids: [], patch: { fill: "#ff0000" } });
    expect(next).toBe(doc);
  });
});

describe("applyCommand — delete-shapes", () => {
  it("removes several shapes at once; unknown ids are ignored (tolerant, like removal always is)", () => {
    const doc = docWith(makeRect("s1"), makeRect("s2"), makeRect("s3"));
    const next = run(doc, { type: "delete-shapes", ids: ["s1", "s3", "ghost"] });
    expect(next.shapes.map((s) => s.id)).toEqual(["s2"]);
  });

  it("nothing removed → same document reference", () => {
    const doc = docWith(makeRect("s1"));
    const next = run(doc, { type: "delete-shapes", ids: ["ghost"] });
    expect(next).toBe(doc);
  });

  it("empty ids → same document reference", () => {
    const doc = docWith(makeRect("s1"));
    expect(run(doc, { type: "delete-shapes", ids: [] })).toBe(doc);
  });
});

describe("applyCommand — reorder-shapes (P2 §2.1.5: z-order IS document order, first = bottom)", () => {
  const three = () => docWith(makeRect("A"), makeRect("B"), makeRect("C"));

  it("to-front moves a shape to the top", () => {
    const next = run(three(), { type: "reorder-shapes", action: "to-front", ids: ["B"] });
    expect(next.shapes.map((s) => s.id)).toEqual(["A", "C", "B"]);
  });

  it("to-front with multiple ids preserves their relative order (§2.1.5)", () => {
    const doc = docWith(makeRect("A"), makeRect("B"), makeRect("C"), makeRect("D"));
    const next = run(doc, { type: "reorder-shapes", action: "to-front", ids: ["A", "C"] });
    expect(next.shapes.map((s) => s.id)).toEqual(["B", "D", "A", "C"]);
  });

  it("to-back moves a shape to the bottom, preserving multi-id relative order", () => {
    const doc = docWith(makeRect("A"), makeRect("B"), makeRect("C"), makeRect("D"));
    // The moved block keeps its ORIGINAL z-order relation (B sat below D,
    // so B stays below D inside the block) — document order, not id-arg order.
    const next = run(doc, { type: "reorder-shapes", action: "to-back", ids: ["D", "B"] });
    expect(next.shapes.map((s) => s.id)).toEqual(["B", "D", "A", "C"]);
  });

  it("forward moves a shape up one step", () => {
    const next = run(three(), { type: "reorder-shapes", action: "forward", ids: ["B"] });
    expect(next.shapes.map((s) => s.id)).toEqual(["A", "C", "B"]);
  });

  it("forward moves a CONTIGUOUS selection up as one unit", () => {
    const doc = docWith(makeRect("A"), makeRect("B"), makeRect("C"), makeRect("D"));
    const next = run(doc, { type: "reorder-shapes", action: "forward", ids: ["B", "C"] });
    expect(next.shapes.map((s) => s.id)).toEqual(["A", "D", "B", "C"]);
  });

  it("forward moves isolated targets each exactly one step (relative order kept)", () => {
    const doc = docWith(makeRect("A"), makeRect("B"), makeRect("C"), makeRect("D"), makeRect("E"));
    const next = run(doc, { type: "reorder-shapes", action: "forward", ids: ["B", "D"] });
    expect(next.shapes.map((s) => s.id)).toEqual(["A", "C", "B", "E", "D"]);
  });

  it("backward is the mirror: one step down, contiguous selection moves as a unit", () => {
    const single = run(three(), { type: "reorder-shapes", action: "backward", ids: ["B"] });
    expect(single.shapes.map((s) => s.id)).toEqual(["B", "A", "C"]);
    const doc = docWith(makeRect("A"), makeRect("B"), makeRect("C"), makeRect("D"));
    const block = run(doc, { type: "reorder-shapes", action: "backward", ids: ["B", "C"] });
    expect(block.shapes.map((s) => s.id)).toEqual(["B", "C", "A", "D"]);
  });

  it("boundary no-ops, explicitly: same reference for all four saturated cases", () => {
    const doc = three();
    const frozen = deepFreeze(doc);
    // to-front on the top shape → identical order.
    expect(applyCommand(frozen, { type: "reorder-shapes", action: "to-front", ids: ["C"] })).toBe(frozen);
    // forward on the top shape → nothing above it.
    expect(applyCommand(frozen, { type: "reorder-shapes", action: "forward", ids: ["C"] })).toBe(frozen);
    // to-back on the bottom shape.
    expect(applyCommand(frozen, { type: "reorder-shapes", action: "to-back", ids: ["A"] })).toBe(frozen);
    // backward on the bottom shape → nothing below it.
    expect(applyCommand(frozen, { type: "reorder-shapes", action: "backward", ids: ["A"] })).toBe(frozen);
    // to-front when EVERY shape is a target → identical order.
    expect(
      applyCommand(frozen, { type: "reorder-shapes", action: "to-front", ids: ["A", "B", "C"] }),
    ).toBe(frozen);
    // forward on a contiguous block already at the top.
    expect(
      applyCommand(frozen, { type: "reorder-shapes", action: "forward", ids: ["B", "C"] }),
    ).toBe(frozen);
  });

  it("unknown ids are ignored; a command whose ids all miss → same reference", () => {
    const doc = deepFreeze(three());
    expect(
      applyCommand(doc, { type: "reorder-shapes", action: "to-front", ids: ["ghost"] }),
    ).toBe(doc);
    const next = run(three(), { type: "reorder-shapes", action: "to-front", ids: ["ghost", "B"] });
    expect(next.shapes.map((s) => s.id)).toEqual(["A", "C", "B"]);
  });

  it("empty ids → same document reference", () => {
    const doc = deepFreeze(three());
    expect(
      applyCommand(doc, { type: "reorder-shapes", action: "to-front", ids: [] }),
    ).toBe(doc);
  });
});

describe("applyCommand — set-canvas-size", () => {
  it("applies width/height", () => {
    const next = run(createDefaultDocument(), { type: "set-canvas-size", width: 1280, height: 720 });
    expect(next.canvas).toEqual({ width: 1280, height: 720 });
  });

  it("clamps to the recorded 16–8192 bounds (§5.2)", () => {
    const small = run(createDefaultDocument(), { type: "set-canvas-size", width: 1, height: 99999 });
    expect(small.canvas).toEqual({ width: CANVAS_MIN_SIZE, height: CANVAS_MAX_SIZE });
  });

  it("identical size → same document reference", () => {
    const doc = createDefaultDocument();
    const next = applyCommand(deepFreeze(doc), { type: "set-canvas-size", width: 800, height: 600 });
    expect(next).toBe(doc);
  });

  it("non-finite values keep the current dimension per axis", () => {
    const doc = createDefaultDocument();
    const next = applyCommand(deepFreeze(doc), { type: "set-canvas-size", width: Number.NaN, height: 900 });
    expect(next.canvas).toEqual({ width: 800, height: 900 });
  });

  it("keeps the canvas background paint (TODO 6.14a — a resize must not clear it)", () => {
    const doc = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "color", color: "#ff0000" },
    });
    const next = applyCommand(deepFreeze(doc), { type: "set-canvas-size", width: 1280, height: 720 });
    expect(next.canvas).toEqual({ width: 1280, height: 720, background: { kind: "color", color: "#ff0000" } });
  });
});

describe("applyCommand — set-canvas-background (TODO 6.14a, union 6.14f)", () => {
  it("sets a color background", () => {
    const next = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "color", color: "#123456" },
    });
    expect(next.canvas.background).toEqual({ kind: "color", color: "#123456" });
  });

  it("sets a gradient background", () => {
    const next = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "gradient", angle: 90, from: "#ff0000", to: "#0000ff" },
    });
    expect(next.canvas.background).toEqual({
      kind: "gradient", angle: 90, from: "#ff0000", to: "#0000ff",
    });
  });

  it("sets an image background", () => {
    const next = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "image", src: "data:image/png;base64,AAAA", fit: "cover" },
    });
    expect(next.canvas.background).toEqual({
      kind: "image", src: "data:image/png;base64,AAAA", fit: "cover",
    });
  });

  it("identical color value → same document reference (no empty undo entry)", () => {
    const doc = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "color", color: "#123456" },
    });
    const next = applyCommand(deepFreeze(doc), {
      type: "set-canvas-background",
      background: { kind: "color", color: "#123456" },
    });
    expect(next).toBe(doc);
  });

  it("an equal gradient built as a NEW object → same document reference (deep equality)", () => {
    // Reference identity cannot detect "same gradient, new object" — the deep
    // sameCanvasBackground comparison must, or every scrub stacks empty entries.
    const doc = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "gradient", angle: 45, from: "#a", to: "#b" },
    });
    const next = applyCommand(deepFreeze(doc), {
      type: "set-canvas-background",
      background: { kind: "gradient", angle: 45, from: "#a", to: "#b" },
    });
    expect(next).toBe(doc);
  });

  it("folds a gradient angle into [0, 360) on store (360° ≡ 0°)", () => {
    const wrapped = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "gradient", angle: 360, from: "#a", to: "#b" },
    });
    expect(wrapped.canvas.background).toEqual({ kind: "gradient", angle: 0, from: "#a", to: "#b" });
    const negative = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "gradient", angle: -90, from: "#a", to: "#b" },
    });
    expect(negative.canvas.background).toEqual({ kind: "gradient", angle: 270, from: "#a", to: "#b" });
  });

  it("dispatching the folded angle again is a no-op (normalization prevents empty entries)", () => {
    const doc = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "gradient", angle: 360, from: "#a", to: "#b" }, // stores 0
    });
    const next = applyCommand(deepFreeze(doc), {
      type: "set-canvas-background",
      background: { kind: "gradient", angle: 0, from: "#a", to: "#b" },
    });
    expect(next).toBe(doc);
  });

  it("clearing an ABSENT background is a no-op (absent and null are the same state)", () => {
    const doc = createDefaultDocument();
    const next = applyCommand(deepFreeze(doc), {
      type: "set-canvas-background",
      background: null,
    });
    expect(next).toBe(doc);
  });

  it("clears a set background back to null", () => {
    const doc = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "color", color: "#123456" },
    });
    const next = applyCommand(deepFreeze(doc), {
      type: "set-canvas-background",
      background: null,
    });
    expect(next.canvas.background).toBe(null);
  });

  it("switching kind replaces the paint (color → image, no merged fields)", () => {
    const doc = run(createDefaultDocument(), {
      type: "set-canvas-background",
      background: { kind: "color", color: "#123456" },
    });
    const next = applyCommand(deepFreeze(doc), {
      type: "set-canvas-background",
      background: { kind: "image", src: "data:image/gif;base64,BBBB", fit: "stretch" },
    });
    expect(next.canvas.background).toEqual({
      kind: "image", src: "data:image/gif;base64,BBBB", fit: "stretch",
    });
  });
});