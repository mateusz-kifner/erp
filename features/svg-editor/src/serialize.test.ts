// serialize.ts tests — plain-SVG output rules (stage S4; §7-S4 "string
// snapshots, rounding, none/identity handling"). Pure, offline, no DOM: the
// serializer is pure string construction (§4.1).
//
// Proof areas:
//   - the §4.1 shell: xmlns + width/height/viewBox, document order = z-order
//   - per-kind attribute mapping (all six kinds), `d` VERBATIM, points pairs
//   - rounding to 3 decimals (the only normalization, §2.1.8) incl. no
//     "-0" output and .5-up boundary behavior
//   - omit-the-default discipline: identity transform, opacity 1 — both
//     decided on the ROUNDED components (near-identity stays omitted)
//   - null paint → explicit "none" (the initial fill is black — omission lies)
//   - XML escaping of attribute values (& < > ")
//   - fill-rule always emitted (plan-literal §4.1 snippet)

import { describe, expect, it } from "vitest";
import { rotateDeg } from "./geometry";
import {
  createDefaultStyle,
  IDENTITY_MATRIX,
  type EditorDocument,
  type EllipseShape,
  type LineShape,
  type PathShape,
  type PolygonShape,
  type PolylineShape,
  type RectShape,
  type Style,
} from "./model";
import { serializeDocument } from "./serialize";

function doc(
  shapes: EditorDocument["shapes"],
  canvas?: {
    width: number;
    height: number;
    background?: EditorDocument["canvas"]["background"];
  },
): EditorDocument {
  return { canvas: canvas ?? { width: 800, height: 600 }, shapes };
}

function rect(over: Partial<RectShape> = {}): RectShape {
  return {
    id: "s1",
    kind: "rect",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...over,
  };
}

function ellipse(over: Partial<EllipseShape> = {}): EllipseShape {
  return {
    id: "s1",
    kind: "ellipse",
    cx: 0,
    cy: 0,
    rx: 0,
    ry: 0,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...over,
  };
}

function line(over: Partial<LineShape> = {}): LineShape {
  return {
    id: "s1",
    kind: "line",
    x1: 0,
    y1: 0,
    x2: 0,
    y2: 0,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...over,
  };
}

function path(over: Partial<PathShape> = {}): PathShape {
  return {
    id: "s1",
    kind: "path",
    d: "",
    fillRule: "nonzero",
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...over,
  };
}

function polygon(over: Partial<PolygonShape> = {}): PolygonShape {
  return {
    id: "s1",
    kind: "polygon",
    points: [],
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...over,
  };
}

function polyline(over: Partial<PolylineShape> = {}): PolylineShape {
  return {
    id: "s1",
    kind: "polyline",
    points: [],
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...over,
  };
}

function withStyle(over: Partial<Style>): Style {
  return { ...createDefaultStyle(), ...over };
}

const SHELL_OPEN =
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">';

describe("svg shell (§4.1)", () => {
  it("empty document → shell only, trailing newline", () => {
    expect(serializeDocument(doc([]))).toBe(`${SHELL_OPEN}\n</svg>\n`);
  });

  it("canvas size drives width/height/viewBox 1:1 (§4.1)", () => {
    const out = serializeDocument(
      doc([], { width: 400.5, height: 300 }),
    );
    expect(out.startsWith(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400.5" height="300" viewBox="0 0 400.5 300">',
    )).toBe(true);
  });

  it("document order = element order (first = bottom, §2.1.5)", () => {
    const out = serializeDocument(
      doc([
        rect({ id: "s1", x: 1 }),
        rect({ id: "s2", x: 2 }),
        rect({ id: "s3", x: 3 }),
      ]),
    );
    const xs = [...out.matchAll(/x="(\d+)"/g)].map((m) => m[1]);
    expect(xs).toEqual(["1", "2", "3"]);
  });
});

// ---------------------------------------------------------------------------
// Canvas background paint (TODO 6.14f export decision — the background IS
// emitted; see serializeBackground's header for the reasoning)
// ---------------------------------------------------------------------------

describe("canvas background serialization (TODO 6.14f)", () => {
  it("no background → no defs, no image, no background rect (white paper is a view convention, not exported)", () => {
    const out = serializeDocument(doc([rect()]));
    expect(out).not.toContain("<defs>");
    expect(out).not.toContain("<image");
    expect(out).not.toContain("url(#");
  });

  it("color → a bottom-most full-canvas rect with the fill (alpha preserved)", () => {
    const out = serializeDocument(
      doc([], { width: 800, height: 600, background: { kind: "color", color: "#ff000080" } }),
    );
    expect(out).toBe(
      [
        SHELL_OPEN,
        '  <rect x="0" y="0" width="800" height="600" fill="#ff000080"/>',
        "</svg>",
      ].join("\n") + "\n",
    );
  });

  it("the background sits BEFORE the shapes (bottom-most, document order = z-order)", () => {
    const out = serializeDocument(
      doc([rect({ id: "s1" })], {
        width: 800,
        height: 600,
        background: { kind: "color", color: "#ff0000" },
      }),
    );
    const bgIdx = out.indexOf('width="800" height="600" fill="#ff0000"');
    const shapeIdx = out.indexOf('width="10" height="10"');
    expect(bgIdx).toBeGreaterThanOrEqual(0);
    expect(shapeIdx).toBeGreaterThan(bgIdx);
  });

  it("gradient → a userSpaceOnUse linearGradient in defs + a rect referencing it (exact, angle 0)", () => {
    const out = serializeDocument(
      doc([], {
        width: 800,
        height: 600,
        background: { kind: "gradient", angle: 0, from: "#ff0000", to: "#0000ff" },
      }),
    );
    // 800×600 at 0°: the ramp runs (0,300) → (800,300), centered vertically.
    expect(out).toBe(
      [
        SHELL_OPEN,
        "  <defs>",
        '    <linearGradient id="svg-editor-canvas-bg" gradientUnits="userSpaceOnUse" x1="0" y1="300" x2="800" y2="300">',
        '      <stop offset="0" stop-color="#ff0000"/>',
        '      <stop offset="1" stop-color="#0000ff"/>',
        "    </linearGradient>",
        "  </defs>",
        '  <rect x="0" y="0" width="800" height="600" fill="url(#svg-editor-canvas-bg)"/>',
        "</svg>",
      ].join("\n") + "\n",
    );
  });

  it("gradient angle 90 runs top→bottom (the shared canvasGradientLine math, rounded to 3 decimals)", () => {
    const out = serializeDocument(
      doc([], {
        width: 800,
        height: 600,
        background: { kind: "gradient", angle: 90, from: "#a", to: "#b" },
      }),
    );
    expect(out).toContain(
      '<linearGradient id="svg-editor-canvas-bg" gradientUnits="userSpaceOnUse" x1="400" y1="0" x2="400" y2="600">',
    );
  });

  it("image → an <image> sized to the page with the fit's preserveAspectRatio + href", () => {
    const out = serializeDocument(
      doc([], {
        width: 400,
        height: 300,
        background: { kind: "image", src: "data:image/png;base64,AAAA", fit: "cover" },
      }),
    );
    expect(out).toBe(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">',
        '  <image x="0" y="0" width="400" height="300" preserveAspectRatio="xMidYMid slice" href="data:image/png;base64,AAAA"/>',
        "</svg>",
      ].join("\n") + "\n",
    );
  });

  it("image fits map to the SVG-native preserveAspectRatio values (one authority: the model constant)", () => {
    const serializeFit = (fit: "cover" | "contain" | "stretch"): string =>
      serializeDocument(
        doc([], { width: 100, height: 100, background: { kind: "image", src: "x", fit } }),
      );
    expect(serializeFit("cover")).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(serializeFit("contain")).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(serializeFit("stretch")).toContain('preserveAspectRatio="none"');
  });

  it("background paint values are XML-escaped (& < > \") like every other attribute", () => {
    const out = serializeDocument(
      doc([], {
        width: 100,
        height: 100,
        background: { kind: "image", src: 'a&b"c<d>e', fit: "cover" },
      }),
    );
    expect(out).toContain('href="a&amp;b&quot;c&lt;d&gt;e"');
  });

  it("the background rect follows the 3-decimal rounding discipline (fractional canvas)", () => {
    const out = serializeDocument(
      doc([], { width: 640.4567, height: 480.25, background: { kind: "color", color: "#000" } }),
    );
    expect(out).toContain('<rect x="0" y="0" width="640.457" height="480.25" fill="#000"/>');
  });
});

describe("per-kind attribute mapping", () => {
  it("rect: full style + transform — exact snapshot", () => {
    const out = serializeDocument(
      doc([
        rect({
          x: 10,
          y: 10.5,
          width: 60.25,
          height: 30,
          style: withStyle({
            fill: "#ff0000",
            stroke: "#00ff00",
            strokeWidth: 2.5,
            fillOpacity: 0.5,
            strokeOpacity: 0.25,
          }),
          transform: [1, 0, 0, 1, 5, 6],
        }),
      ]),
    );
    const expected = [
      SHELL_OPEN,
      '  <rect x="10" y="10.5" width="60.25" height="30" fill="#ff0000" stroke="#00ff00" stroke-width="2.5" fill-opacity="0.5" stroke-opacity="0.25" transform="matrix(1 0 0 1 5 6)"/>',
      "</svg>",
    ].join("\n");
    expect(out).toBe(`${expected}\n`);
  });

  it("rect defaults: SVG initial paint, no opacity attrs, no transform", () => {
    const out = serializeDocument(doc([rect()]));
    expect(out).toContain(
      '<rect x="0" y="0" width="10" height="10" fill="#000000" stroke="none" stroke-width="1"/>',
    );
  });

  it("ellipse + line map their base attributes", () => {
    const out = serializeDocument(
      doc([
        ellipse({ cx: 5, cy: 6, rx: 7, ry: 8 }),
        line({ x1: 1, y1: 2, x2: 3, y2: 4 }),
      ]),
    );
    expect(out).toContain(
      '<ellipse cx="5" cy="6" rx="7" ry="8" fill="#000000" stroke="none" stroke-width="1"/>',
    );
    expect(out).toContain(
      '<line x1="1" y1="2" x2="3" y2="4" fill="#000000" stroke="none" stroke-width="1"/>',
    );
  });

  it("path: d VERBATIM (§2.1.8) + fill-rule always emitted", () => {
    const irregular = "M1,1  C2.5,3   4,5  6,7  z";
    const out = serializeDocument(
      doc([path({ d: irregular, fillRule: "evenodd" })]),
    );
    expect(out).toContain(`<path d="${irregular}" fill-rule="evenodd" `);
    const outNonzero = serializeDocument(doc([path({ d: "M0 0" })]));
    expect(outNonzero).toContain('<path d="M0 0" fill-rule="nonzero" ');
  });

  it("polyline/polygon: points as 'x,y x,y' pairs", () => {
    const out = serializeDocument(
      doc([
        polygon({ points: [[10, 10], [20.5, 20]] }),
        polyline({ points: [[1, 2], [3, 4], [5, 6]] }),
      ]),
    );
    expect(out).toContain('points="10,10 20.5,20"');
    expect(out).toContain('points="1,2 3,4 5,6"');
  });

  it("empty points array → points=\"\" (valid, degenerate)", () => {
    const out = serializeDocument(doc([polygon()]));
    expect(out).toContain('<polygon points=""');
  });
});

describe("paint rules (§4.1)", () => {
  it("null paint → explicit fill=\"none\" / stroke=\"none\"", () => {
    const out = serializeDocument(
      doc([rect({ style: withStyle({ fill: null, stroke: null }) })]),
    );
    expect(out).toContain('fill="none" stroke="none"');
  });

  it("opacity omitted at 1 (§2.1.6), emitted otherwise — incl. 0", () => {
    const omitted = serializeDocument(doc([rect()]));
    expect(omitted).not.toContain("fill-opacity");
    expect(omitted).not.toContain("stroke-opacity");

    const emitted = serializeDocument(
      doc([rect({ style: withStyle({ fillOpacity: 0, strokeOpacity: 0.25 }) })]),
    );
    expect(emitted).toContain('fill-opacity="0"');
    expect(emitted).toContain('stroke-opacity="0.25"');
  });

  it("omit-at-1 is decided on the ROUNDED value (stability)", () => {
    const out = serializeDocument(
      doc([rect({ style: withStyle({ fillOpacity: 1.0000000001 }) })]),
    );
    // 1.0000000001 rounds to "1" — emitting fill-opacity="1" would parse
    // back to 1 and then be omitted: unstable. Omit instead.
    expect(out).not.toContain("fill-opacity");
  });
});

describe("transform rules (§4.1)", () => {
  it("identity → attribute omitted", () => {
    const out = serializeDocument(doc([rect()]));
    expect(out).not.toContain("transform=");
  });

  it("near-identity (rotate(360) residue) → omitted — rounded components", () => {
    const out = serializeDocument(doc([rect({ transform: rotateDeg(360) })]));
    expect(out).not.toContain("transform=");
  });

  it("non-identity → matrix(a b c d e f), 3-decimal", () => {
    const out = serializeDocument(
      doc([rect({ transform: [0.5, 0, 0, 2, 10.0004, -3] })]),
    );
    expect(out).toContain('transform="matrix(0.5 0 0 2 10 -3)"');
  });

  it("sub-0.0005 translation rounds to the identity → omitted", () => {
    const out = serializeDocument(doc([rect({ transform: [1, 0, 0, 1, 0.0001, 0] })]));
    expect(out).not.toContain("transform=");
  });
});

describe("numeric formatting (§4.1 — the only normalization)", () => {
  it("rounds to 3 decimals, .5 up", () => {
    const out = serializeDocument(
      doc([rect({ width: 1.23456, height: 1.2344 })]),
    );
    expect(out).toContain('width="1.235"');
    expect(out).toContain('height="1.234"');
  });

  it("integers stay integers; tiny negatives never emit '-0'", () => {
    const out = serializeDocument(doc([rect({ x: -0.0001, y: 20 })]));
    expect(out).toContain('x="0"');
    expect(out).not.toContain("-0");
    expect(out).toContain('y="20"');
  });
});

describe("XML escaping (§4.1 plain-SVG output)", () => {
  it("attribute values escape & < > \"", () => {
    const out = serializeDocument(
      doc([rect({ style: withStyle({ fill: 'a&b<c>d"e' }) })]),
    );
    expect(out).toContain('fill="a&amp;b&lt;c&gt;d&quot;e"');
  });

  it("d escapes at the XML level only — the DOM parser undoes it (§2.1.8 identity survives)", () => {
    const out = serializeDocument(
      doc([path({ d: 'M0 0 L&<>"x' })]),
    );
    expect(out).toContain('d="M0 0 L&amp;&lt;&gt;&quot;x"');
  });
});