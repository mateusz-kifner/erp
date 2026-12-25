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
  clampZoom,
  createDefaultDocument,
  createDefaultStyle,
  createDefaultView,
  createInitialState,
  createShapeIdFactory,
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