// Durable unit tests for the S1 document model (step 6.8; plan §3.3 + §2.1).
// Pure TS, node env, offline — no DOM, no SVG.js, no React (hexagonal rules).
//
// What these pin:
//   - the recorded defaults (document, style, view) and the canvas/zoom bounds,
//   - session-local shape id allocation ("s1", "s2", … per instance, §4.2),
//   - the six v1 shape kinds ROUND-TRIPPING through the model: the snapshot
//     is plain serializable data (§3.6), so JSON round-trip must be lossless —
//     path `d` verbatim, points arrays, Matrix6 transforms, opacity fields.
import { describe, expect, it } from "vitest";

import {
  CANVAS_MAX_SIZE,
  CANVAS_MIN_SIZE,
  DEFAULT_CANVAS_HEIGHT,
  DEFAULT_CANVAS_WIDTH,
  DEFAULT_GRID_SIZE,
  DEFAULT_STYLE,
  IDENTITY_MATRIX,
  SELECT_TOOL_ID,
  ZOOM_MAX,
  ZOOM_MIN,
  canvasGradientLine,
  clampZoom,
  createDefaultDocument,
  createDefaultStyle,
  createDefaultView,
  createInitialState,
  createShapeIdFactory,
  normalizeCanvasAngle,
  normalizeCanvasBackground,
  sameCanvasBackground,
  type CanvasBackground,
  type EditorDocument,
  type Shape,
} from "./model";

/** One shape of every v1 kind with distinctive values (§2.1: path/polyline/polygon added by P2). */
function allKindsDocument(): EditorDocument {
  const shapes: Shape[] = [
    {
      id: "s1",
      kind: "rect",
      x: 10,
      y: 20,
      width: 100,
      height: 50,
      style: {
        fill: "#ff0000",
        stroke: "#00ff00",
        strokeWidth: 2.5,
        fillOpacity: 0.5,
        strokeOpacity: 0.25,
      },
      transform: [2, 0, 0, 2, 5, 5],
    },
    {
      id: "s2",
      kind: "ellipse",
      cx: 30,
      cy: 40,
      rx: 15,
      ry: 7.5,
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    },
    {
      id: "s3",
      kind: "line",
      x1: 0,
      y1: 0,
      x2: 64.25,
      y2: -12,
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    },
    {
      // `d` is VERBATIM — irregular whitespace and case must survive exactly
      // (§2.1.8: the raw string is the source of truth; nothing normalizes it).
      id: "s4",
      kind: "path",
      d: "M 10 10  C 20 20 , 40 20 50 10 Z m 5 5 l 5 5",
      fillRule: "evenodd",
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    },
    {
      id: "s5",
      kind: "polyline",
      points: [
        [0, 0],
        [10.5, -2.25],
        [20, 0],
      ],
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    },
    {
      id: "s6",
      kind: "polygon",
      points: [
        [1, 1],
        [9, 1],
        [5, 8],
      ],
      style: createDefaultStyle(),
      transform: IDENTITY_MATRIX,
    },
  ];
  return { canvas: { width: DEFAULT_CANVAS_WIDTH, height: DEFAULT_CANVAS_HEIGHT }, shapes };
}

describe("model — defaults and bounds", () => {
  it("createDefaultDocument is the 800×600 empty canvas (§4.2 fallback size, adjudication #11)", () => {
    const doc = createDefaultDocument();
    expect(doc.canvas).toEqual({ width: 800, height: 600 });
    expect(doc.shapes).toEqual([]);
  });

  it("createDefaultDocument hands out fresh objects every call (no shared references)", () => {
    const a = createDefaultDocument();
    const b = createDefaultDocument();
    expect(a).not.toBe(b);
    expect(a.canvas).not.toBe(b.canvas);
    expect(a.shapes).not.toBe(b.shapes);
  });

  it("DEFAULT_STYLE matches the SVG spec's initial presentation values", () => {
    // Recorded S1 judgment: "no attribute" maps to the SVG initial values
    // (fill black, stroke none, width 1, opacities 1) so unstyled shapes
    // render identically in every viewer.
    expect(DEFAULT_STYLE).toEqual({
      fill: "#000000",
      stroke: null,
      strokeWidth: 1,
      fillOpacity: 1,
      strokeOpacity: 1,
    });
  });

  it("createDefaultStyle returns a fresh object, never the shared constant", () => {
    const s = createDefaultStyle();
    expect(s).toEqual(DEFAULT_STYLE);
    expect(s).not.toBe(DEFAULT_STYLE);
    s.fill = "#123456";
    expect(DEFAULT_STYLE.fill).toBe("#000000");
  });

  it("createDefaultView is zoom 1, pan 0/0, grid off, snap on, gridSize 10, checkerboard off (§2.1.1/§2.1.2, TODO 6.14a)", () => {
    const view = createDefaultView();
    expect(view).toEqual({
      zoom: 1,
      panX: 0,
      panY: 0,
      showGrid: false,
      snapEnabled: true,
      gridSize: DEFAULT_GRID_SIZE,
      showCheckerboard: false,
    });
    expect(DEFAULT_GRID_SIZE).toBe(10);
  });

  it("a default document carries NO canvas background key (TODO 6.14a — absent reads as no-fill)", () => {
    const doc = createDefaultDocument();
    expect(Object.hasOwn(doc.canvas, "background")).toBe(false);
    expect(doc.canvas.background ?? null).toBe(null);
  });

  it("clampZoom clamps to [0.1, 8] at both bounds and passes interior values through (§2.1.1)", () => {
    expect(clampZoom(0.05)).toBe(ZOOM_MIN);
    expect(clampZoom(0.1)).toBe(0.1);
    expect(clampZoom(2)).toBe(2);
    expect(clampZoom(8)).toBe(8);
    expect(clampZoom(1000)).toBe(ZOOM_MAX);
  });
});

describe("model — canvas bounds constants", () => {
  it("canvas size bounds are the recorded 16–8192 px (§5.2 precedent)", () => {
    expect(CANVAS_MIN_SIZE).toBe(16);
    expect(CANVAS_MAX_SIZE).toBe(8192);
  });
});

// ---------------------------------------------------------------------------
// Canvas background union (TODO 6.14f) — normalization, equality, gradient line
// ---------------------------------------------------------------------------

describe("model — normalizeCanvasBackground (TODO 6.14f boundary)", () => {
  it("lifts a legacy plain color string to the color variant (≤6.14a drafts)", () => {
    expect(normalizeCanvasBackground("#aabbcc")).toEqual({
      kind: "color",
      color: "#aabbcc",
    });
    // Alpha-aware legacy strings survive verbatim (S5 discipline).
    expect(normalizeCanvasBackground("#ff000080")).toEqual({
      kind: "color",
      color: "#ff000080",
    });
  });

  it("an empty string is no-fill (null), never an empty color", () => {
    expect(normalizeCanvasBackground("")).toBe(null);
  });

  it("null, undefined and non-objects are no-fill", () => {
    expect(normalizeCanvasBackground(null)).toBe(null);
    expect(normalizeCanvasBackground(undefined)).toBe(null);
    expect(normalizeCanvasBackground(42)).toBe(null);
    expect(normalizeCanvasBackground(true)).toBe(null);
  });

  it("passes a valid color/gradient/image union through (angle normalized)", () => {
    const color: CanvasBackground = { kind: "color", color: "#123456" };
    expect(normalizeCanvasBackground(color)).toEqual(color);
    const gradient = normalizeCanvasBackground({
      kind: "gradient",
      angle: 400,
      from: "#a",
      to: "#b",
    });
    expect(gradient).toEqual({ kind: "gradient", angle: 40, from: "#a", to: "#b" });
    const image = normalizeCanvasBackground({
      kind: "image",
      src: "data:image/png;base64,AAAA",
      fit: "contain",
    });
    expect(image).toEqual({
      kind: "image",
      src: "data:image/png;base64,AAAA",
      fit: "contain",
    });
  });

  it("discards garbage variants to no-fill (fail-safe, as the drafts' own rule)", () => {
    expect(normalizeCanvasBackground({ kind: "bogus" })).toBe(null);
    expect(normalizeCanvasBackground({})).toBe(null);
    // color with a missing/empty color field.
    expect(normalizeCanvasBackground({ kind: "color" })).toBe(null);
    expect(normalizeCanvasBackground({ kind: "color", color: "" })).toBe(null);
    // gradient with a missing stop.
    expect(normalizeCanvasBackground({ kind: "gradient", from: "#a" })).toBe(null);
    expect(
      normalizeCanvasBackground({ kind: "gradient", angle: 0, from: "#a", to: "" }),
    ).toBe(null);
    // image with a missing src.
    expect(normalizeCanvasBackground({ kind: "image", fit: "cover" })).toBe(null);
  });

  it("coerces a non-finite gradient angle to 0 and an unknown fit to cover", () => {
    expect(
      normalizeCanvasBackground({
        kind: "gradient",
        angle: Number.NaN,
        from: "#a",
        to: "#b",
      }),
    ).toEqual({ kind: "gradient", angle: 0, from: "#a", to: "#b" });
    expect(
      normalizeCanvasBackground({
        kind: "image",
        src: "data:,",
        fit: "tile",
      }),
    ).toEqual({ kind: "image", src: "data:,", fit: "cover" });
  });
});

describe("model — normalizeCanvasAngle (TODO 6.14f)", () => {
  it("folds into [0, 360) in both directions", () => {
    expect(normalizeCanvasAngle(0)).toBe(0);
    expect(normalizeCanvasAngle(90)).toBe(90);
    expect(normalizeCanvasAngle(360)).toBe(0);
    expect(normalizeCanvasAngle(400)).toBe(40);
    expect(normalizeCanvasAngle(-90)).toBe(270);
    expect(normalizeCanvasAngle(-360)).toBe(0);
  });

  it("non-finite collapses to 0 (recorded)", () => {
    expect(normalizeCanvasAngle(Number.NaN)).toBe(0);
    expect(normalizeCanvasAngle(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("model — sameCanvasBackground (TODO 6.14f deep equality)", () => {
  it("null/absent equality", () => {
    expect(sameCanvasBackground(null, null)).toBe(true);
    expect(sameCanvasBackground(null, { kind: "color", color: "#a" })).toBe(false);
  });

  it("different kinds are never equal", () => {
    expect(
      sameCanvasBackground(
        { kind: "color", color: "#a" },
        { kind: "gradient", angle: 0, from: "#a", to: "#b" },
      ),
    ).toBe(false);
  });

  it("compares each variant's fields (new object, same values → equal)", () => {
    expect(
      sameCanvasBackground(
        { kind: "color", color: "#a" },
        { kind: "color", color: "#a" },
      ),
    ).toBe(true);
    expect(
      sameCanvasBackground(
        { kind: "gradient", angle: 45, from: "#a", to: "#b" },
        { kind: "gradient", angle: 45, from: "#a", to: "#b" },
      ),
    ).toBe(true);
    expect(
      sameCanvasBackground(
        { kind: "gradient", angle: 45, from: "#a", to: "#b" },
        { kind: "gradient", angle: 46, from: "#a", to: "#b" },
      ),
    ).toBe(false);
    expect(
      sameCanvasBackground(
        { kind: "image", src: "data:,x", fit: "cover" },
        { kind: "image", src: "data:,x", fit: "cover" },
      ),
    ).toBe(true);
    expect(
      sameCanvasBackground(
        { kind: "image", src: "data:,x", fit: "cover" },
        { kind: "image", src: "data:,x", fit: "stretch" },
      ),
    ).toBe(false);
  });
});

describe("model — canvasGradientLine (TODO 6.14f, shared by renderer + serializer)", () => {
  it("0° runs left→right across the page's vertical middle", () => {
    // 800×600 at 0°: direction (1,0), projection length = 800, centered.
    const line = canvasGradientLine(800, 600, 0);
    expect(line.x1).toBeCloseTo(0, 6);
    expect(line.y1).toBeCloseTo(300, 6);
    expect(line.x2).toBeCloseTo(800, 6);
    expect(line.y2).toBeCloseTo(300, 6);
  });

  it("90° runs top→bottom across the page's horizontal middle", () => {
    const line = canvasGradientLine(800, 600, 90);
    expect(line.x1).toBeCloseTo(400, 6);
    expect(line.y1).toBeCloseTo(0, 6);
    expect(line.x2).toBeCloseTo(400, 6);
    expect(line.y2).toBeCloseTo(600, 6);
  });

  it("45° spans the diagonal so the whole page is covered (corners included)", () => {
    const line = canvasGradientLine(800, 600, 45);
    // direction (√2/2, √2/2); projection = |800·c| + |600·c| = 1400·c ≈ 989.95.
    const c = Math.SQRT1_2;
    const half = (1400 * c) / 2;
    expect(line.x1).toBeCloseTo(400 - half * c, 6);
    expect(line.y1).toBeCloseTo(300 - half * c, 6);
    expect(line.x2).toBeCloseTo(400 + half * c, 6);
    expect(line.y2).toBeCloseTo(300 + half * c, 6);
    // The line is centered on the page, and its length equals the page's
    // projection onto the gradient direction — so the ramp spans the page and
    // the two opposite corners (0,0) and (800,600) land exactly on the
    // endpoints (coverage; the fill clamps the rest with spreadMethod=pad).
    expect((line.x1 + line.x2) / 2).toBeCloseTo(400, 6);
    expect((line.y1 + line.y2) / 2).toBeCloseTo(300, 6);
    const len = Math.hypot(line.x2 - line.x1, line.y2 - line.y1);
    expect(len).toBeCloseTo(1400 * c, 6);
  });

  it("a zero-size page degenerates to a zero-length line (no NaN)", () => {
    const line = canvasGradientLine(0, 0, 30);
    expect(line.x1).toBe(0);
    expect(line.y1).toBe(0);
    expect(line.x2).toBe(0);
    expect(line.y2).toBe(0);
  });
});

describe("model — shape id factory (§4.2 session-local ids)", () => {
  it("allocates s1, s2, s3, … in order", () => {
    const nextId = createShapeIdFactory();
    expect(nextId()).toBe("s1");
    expect(nextId()).toBe("s2");
    expect(nextId()).toBe("s3");
  });

  it("factories are independent per editor instance (no cross-instance collisions matter — ids are session-local)", () => {
    const a = createShapeIdFactory();
    const b = createShapeIdFactory();
    a();
    expect(b()).toBe("s1"); // b's own counter, untouched by a
  });
});

describe("model — createInitialState", () => {
  it("builds the deterministic initial snapshot (SSR-safe, §1.2)", () => {
    const state = createInitialState();
    expect(state.document).toEqual(createDefaultDocument());
    expect(state.selection).toEqual([]);
    expect(state.activeToolId).toBe(SELECT_TOOL_ID);
    expect(state.view).toEqual(createDefaultView());
    expect(state.canUndo).toBe(false);
    expect(state.canRedo).toBe(false);
  });

  it("adopts a provided document by reference (imported file / draft restore, S4/S10)", () => {
    const doc = allKindsDocument();
    const state = createInitialState(doc);
    expect(state.document).toBe(doc);
  });
});

describe("model — six shape kinds round-trip through the model (JSON = plain data, §3.6)", () => {
  it("all six kinds survive JSON.stringify → JSON.parse losslessly", () => {
    const doc = allKindsDocument();
    const revived: EditorDocument = JSON.parse(JSON.stringify(doc));
    expect(revived).toEqual(doc);
    // Spot-check the fidelity-critical fields explicitly (toEqual on the
    // whole doc can mask a missing field on both sides only if BOTH are
    // undefined — these assert presence, not just equality):
    const [rect, ellipse, line, path, polyline, polygon] = revived.shapes;
    expect(rect?.kind).toBe("rect");
    expect(ellipse?.kind).toBe("ellipse");
    expect(line?.kind).toBe("line");
    expect(path?.kind).toBe("path");
    expect(polyline?.kind).toBe("polyline");
    expect(polygon?.kind).toBe("polygon");
  });

  it("path `d` survives VERBATIM — string identity including irregular whitespace (§2.1.8)", () => {
    const doc = allKindsDocument();
    const revived: EditorDocument = JSON.parse(JSON.stringify(doc));
    const path = revived.shapes[3];
    expect(path?.kind === "path" && path.d).toBe("M 10 10  C 20 20 , 40 20 50 10 Z m 5 5 l 5 5");
  });

  it("opacity fields and Matrix6 transforms survive the round trip (§2.1.6)", () => {
    const doc = allKindsDocument();
    const revived: EditorDocument = JSON.parse(JSON.stringify(doc));
    const rect = revived.shapes[0];
    expect(rect?.style.fillOpacity).toBe(0.5);
    expect(rect?.style.strokeOpacity).toBe(0.25);
    expect(rect?.transform).toEqual([2, 0, 0, 2, 5, 5]);
  });

  it("the model is serializable at every level: initial state round-trips too", () => {
    const state = createInitialState(allKindsDocument());
    expect(JSON.parse(JSON.stringify(state))).toEqual(state);
  });
});