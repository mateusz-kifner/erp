// round-trip.test.ts — the §7-S4 fixture proof: serialize(parse(...)) and
// parse(serialize(...)) over real files, pinned exactly.
//
// The round-trip contract (§4.2, made precise here because the plan's "≡ doc"
// wording is type-loose — recorded observation for the report):
//   1. STRING STABILITY: serialize(parse(serialize(doc))) === serialize(doc)
//      — exact string equality from the first serialization on (rounding is
//      idempotent; omission checks run on rounded components). Pinned for
//      fixture docs, an editor-built doc, AND irrational transforms
//      (rotate(45)/rotate(360) residues) where raw ≠ rounded.
//   2. SEMANTIC EQUALITY: parse(serialize(doc)) ≡ doc within the serializer's
//      3-decimal rounding — transforms are compared after rounding (the only
//      normalization in the pipeline); everything else (geometry, points,
//      styles, canvas, ids, document order) compares EXACT.
//   3. `d` IDENTITY: path data survives with string IDENTITY (§2.1.8 / §8.13
//      landmine) — whitespace, case and relative commands included.
//
// Fixtures (packages/svg-editor/fixtures/):
//   - full-fidelity.svg — every imported feature, 0 skips, all numerics
//     ≤ 3 decimals (so ONLY transforms need rounding-aware comparison)
//   - skips.svg — the counted-skip inventory (20 skips, exact kinds)

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  mul,
  rotateDeg,
  rotationAround,
  scale as gScale,
  skewXDeg,
  skewYDeg,
  translate as gTranslate,
} from "./geometry";
import {
  createDefaultStyle,
  IDENTITY_MATRIX,
  type EditorDocument,
  type Matrix6,
  type PathShape,
  type Shape,
  type ShapeKind,
} from "./model";
import {
  parseSvgDocument,
  type SvgDomParserConstructor,
  type SvgParseResult,
} from "./parse";
import { serializeDocument } from "./serialize";

// Same jsdom injection pattern as parse.test.ts — jsdom ships no types and
// the package deliberately keeps zero runtime deps; the constructor is typed
// structurally through the package's own injection surface.
const nodeRequire = createRequire(import.meta.url);
const { JSDOM } = nodeRequire("jsdom") as {
  JSDOM: new (html?: string) => {
    readonly window: { readonly DOMParser: SvgDomParserConstructor };
  };
};
const DOM_PARSER: SvgDomParserConstructor = new JSDOM("").window.DOMParser;

function readFixture(name: string): string {
  return readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
}

const FULL_SVG = readFixture("full-fidelity.svg");
const SKIPS_SVG = readFixture("skips.svg");

function parse(text: string): SvgParseResult {
  return parseSvgDocument(text, { DOMParser: DOM_PARSER });
}

/** The fixture's three `d` literals, in document order (verbatim §2.1.8). */
function dLiterals(source: string): string[] {
  const out: string[] = [];
  for (const match of source.matchAll(/\sd="([^"]*)"/g)) {
    const value = match[1];
    if (value !== undefined) out.push(value);
  }
  return out;
}

const FULL_D = dLiterals(FULL_SVG);

/** Round like the serializer's fmt (Math.round on ×1000), including -0 → 0. */
function round3(value: number): number {
  const rounded = Math.round(value * 1000) / 1000;
  return rounded === 0 ? 0 : rounded; // mirrors String(-0) === "0"
}

function roundT(matrix: Matrix6): Matrix6 {
  return matrix.map((v) => round3(v)) as unknown as Matrix6;
}

/**
 * A document with every transform rounded the serializer's way — the
 * comparison basis for "≡ doc within the rounding". Geometry/points/styles/
 * ids/canvas are NOT touched: fixture literals are ≤ 3 decimals, so they
 * must survive EXACTLY.
 */
function normalizeDoc(document: EditorDocument): EditorDocument {
  return {
    canvas: document.canvas,
    shapes: document.shapes.map((shape): Shape => {
      const transform = roundT(shape.transform);
      switch (shape.kind) {
        case "rect":
          return { ...shape, transform };
        case "ellipse":
          return { ...shape, transform };
        case "line":
          return { ...shape, transform };
        case "path":
          return { ...shape, transform };
        case "polygon":
          return { ...shape, transform };
        case "polyline":
          return { ...shape, transform };
        default:
          throw new Error("normalizeDoc: uncovered shape kind");
      }
    }),
  };
}

function shapeAt(document: EditorDocument, index: number): Shape {
  const shape = document.shapes[index];
  if (shape === undefined) throw new Error(`no shape at index ${index}`);
  return shape;
}

function pathsOf(document: EditorDocument): PathShape[] {
  return document.shapes.filter((s): s is PathShape => s.kind === "path");
}

// The nested-group world transform shared by fixture shapes 17–19:
// outer list "translate(100 100) rotate(30)" then inner "scale(2)".
const NESTED_BASE = mul(mul(gTranslate(100, 100), rotateDeg(30)), gScale(2, 2));

describe("full-fidelity.svg — import fidelity (§7-S4)", () => {
  it("21 shapes in document order, canvas from viewBox, zero skips", () => {
    const r = parse(FULL_SVG);
    const expectedKinds: ShapeKind[] = [
      "rect", "ellipse", "ellipse", "line", "path", "path",
      "polygon", "polyline",
      "rect", "rect", "rect", "rect", "rect", "rect", "rect", "rect", "rect",
      "rect",
      "ellipse", "path", "rect",
    ];
    expect(r.document.shapes.map((s) => s.kind)).toEqual(expectedKinds);
    expect(r.document.shapes.map((s) => s.id)).toEqual(
      expectedKinds.map((_, i) => `s${i + 1}`),
    );
    expect(r.document.canvas).toEqual({ width: 400, height: 300 });
    expect(r.skipped.count).toBe(0);
    expect(r.skipped.kinds).toEqual({});
  });

  it("every `d` survives VERBATIM (§2.1.8 / §8.13 landmine)", () => {
    const r = parse(FULL_SVG);
    expect(pathsOf(r.document).map((p) => p.d)).toEqual(FULL_D);
  });

  it("geometry spot-checks: attributes → model fields exactly", () => {
    const r = parse(FULL_SVG);
    expect(shapeAt(r.document, 0)).toMatchObject({
      kind: "rect", x: 10, y: 10.5, width: 60.25, height: 30,
    });
    expect(shapeAt(r.document, 1)).toMatchObject({
      kind: "ellipse", cx: 100, cy: 50, rx: 20, ry: 20,
    });
    expect(shapeAt(r.document, 2)).toMatchObject({
      kind: "ellipse", cx: 150.125, cy: 60, rx: 30.5, ry: 10.25,
    });
    expect(shapeAt(r.document, 3)).toMatchObject({
      kind: "line", x1: 10, y1: 100, x2: 90.75, y2: 140.5,
    });
    expect(shapeAt(r.document, 6)).toMatchObject({
      kind: "polygon", points: [[10, 10], [20.5, 20], [30, 10]],
    });
    expect(shapeAt(r.document, 7)).toMatchObject({
      kind: "polyline", points: [[5, 5], [15, 25], [25, 5]],
    });
  });

  it("every transform syntax → the exact geometry-primitive matrix", () => {
    const document = parse(FULL_SVG).document;
    const t = (i: number): Matrix6 => shapeAt(document, i).transform;
    expect(t(0)).toEqual([1, 0, 0, 1, 5, 6]); // translate(5 6)
    expect(t(9)).toEqual([1.5, 0, 0, 1.5, 0, 0]); // scale(1.5)
    expect(t(10)).toEqual([2, 0, 0, 3, 0, 0]); // scale(2 3)
    expect(t(11)).toEqual(rotateDeg(45)); // rotate(45)
    expect(t(12)).toEqual(rotationAround(20, 0, 15)); // rotate(15 20)
    expect(t(13)).toEqual(rotationAround(20, 20, 30)); // rotate(30 20 20)
    expect(t(14)).toEqual([0.5, 0, 0, 2, 10, 10]); // matrix(0.5 0 0 2 10 10)
    expect(t(15)).toEqual(
      mul(mul(mul(skewYDeg(10), gScale(2, 2)), gTranslate(3, 4)), rotationAround(10, 10, 45)),
    );
    expect(t(16)).toEqual(IDENTITY_MATRIX); // transform="" → identity
  });

  it("nested groups: composed transforms + inherited style/fill-rule", () => {
    const r = parse(FULL_SVG);
    expect(shapeAt(r.document, 17).transform).toEqual(NESTED_BASE);
    expect(shapeAt(r.document, 18).transform).toEqual(mul(NESTED_BASE, skewXDeg(20)));
    expect(shapeAt(r.document, 19).transform).toEqual(NESTED_BASE);

    const styles = [17, 18, 19].map((i) => shapeAt(r.document, i).style);
    for (const style of styles) {
      expect(style.fill).toBe("green"); // inherited through BOTH groups
    }
    expect(pathsOf(r.document)[2]?.fillRule).toBe("nonzero"); // own override wins
    expect(pathsOf(r.document)[0]?.fillRule).toBe("evenodd");
    expect(pathsOf(r.document)[1]?.fillRule).toBe("evenodd");
  });

  it("cascade + passthrough styles", () => {
    const r = parse(FULL_SVG);
    expect(shapeAt(r.document, 0).style).toEqual({
      fill: "#ff0000", stroke: "#00ff00", strokeWidth: 2.5,
      fillOpacity: 0.5, strokeOpacity: 0.25,
    });
    expect(shapeAt(r.document, 1).style).toEqual({
      fill: "blue", stroke: null, strokeWidth: 1, fillOpacity: 1, strokeOpacity: 1,
    });
    expect(shapeAt(r.document, 2).style).toMatchObject({
      fill: "#123456", strokeWidth: 3, fillOpacity: 0.5,
    });
    expect(shapeAt(r.document, 5).style).toMatchObject({
      fill: null, stroke: "#000000", strokeWidth: 1.5,
    });
    expect(shapeAt(r.document, 8).style.fill).toBe("blue"); // style attr outranks fill="red"
    expect(shapeAt(r.document, 20).style.fill).toBe("teal"); // inside <a>
  });
});

describe("round trip (§4.2 / §7-S4)", () => {
  it("serialize → parse → serialize is STRING-STABLE; values ≡ within rounding", () => {
    const r1 = parse(FULL_SVG);
    const s1 = serializeDocument(r1.document);

    const r2 = parse(s1);
    expect(normalizeDoc(r2.document)).toEqual(normalizeDoc(r1.document));
    expect(r2.skipped).toEqual({ count: 0, kinds: {} });
    expect(serializeDocument(r2.document)).toBe(s1);
  });

  it("`d` identity survives the FULL cycle (string-exact, not just rounded)", () => {
    const s1 = serializeDocument(parse(FULL_SVG).document);
    const r2 = parse(s1);
    expect(pathsOf(r2.document).map((p) => p.d)).toEqual(FULL_D);
  });

  it("the serialized fixture is a plain-SVG shell with one element per line", () => {
    const s1 = serializeDocument(parse(FULL_SVG).document);
    expect(s1.startsWith(
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">',
    )).toBe(true);
    expect(s1.endsWith("\n</svg>\n")).toBe(true);
    expect(s1.trimEnd().split("\n")).toHaveLength(23); // open + 21 + close
    expect(s1).not.toContain("data-"); // no editor metadata (§4.1)
  });

  it("an editor-built document survives serialize → parse with FULL equality", () => {
    // Everything ≤ 3 decimals + 3-decimal-exact transforms → NO rounding
    // slack needed: the comparison is a plain toEqual (the strongest form).
    const document: EditorDocument = {
      canvas: { width: 640, height: 480 },
      shapes: [
        {
          id: "s1", kind: "rect", x: 10, y: 20, width: 100.5, height: 40,
          style: { fill: "#ff0000", stroke: null, strokeWidth: 2, fillOpacity: 0.5, strokeOpacity: 1 },
          transform: IDENTITY_MATRIX,
        },
        {
          id: "s2", kind: "ellipse", cx: 30.25, cy: 40, rx: 10, ry: 5.5,
          style: createDefaultStyle(),
          transform: [2, 0, 0, 3, 10.5, -4],
        },
        {
          id: "s3", kind: "line", x1: -5, y1: 0.5, x2: 60, y2: 70,
          style: createDefaultStyle(),
          transform: IDENTITY_MATRIX,
        },
        {
          id: "s4", kind: "path", d: "M 1.5 2.5 C 3 4, 5 6, 7.25 8 L 9 10 z",
          fillRule: "evenodd",
          style: { fill: null, stroke: "blue", strokeWidth: 1.5, fillOpacity: 1, strokeOpacity: 0.25 },
          // an EXACT rotate(90) — mul(rotateDeg(90), …) would carry the
          // 6.1e-17 cos residue and break the no-slack toEqual below
          transform: [0, 1, -1, 0, 1.5, -2.5],
        },
        {
          id: "s5", kind: "polygon", points: [[0, 0], [10.5, 0], [10, 10.25]],
          style: createDefaultStyle(),
          transform: IDENTITY_MATRIX,
        },
        {
          id: "s6", kind: "polyline", points: [[1, 1], [2, 2]],
          style: createDefaultStyle(),
          transform: [0.5, 0, 0, 0.5, 0, 0],
        },
      ],
    };
    const s = serializeDocument(document);
    const r = parse(s);
    expect(r.document).toEqual(document);
    expect(r.skipped).toEqual({ count: 0, kinds: {} });
    expect(pathsOf(r.document)[0]?.d).toBe("M 1.5 2.5 C 3 4, 5 6, 7.25 8 L 9 10 z");
  });

  it("irrational transforms: stability holds from the FIRST serialization", () => {
    // rotate(45) residues round to 0.707; rotate(360) is near-identity and
    // must stay OMITTED through the cycle (rounded-component checks).
    for (const transform of [
      rotateDeg(45),
      rotateDeg(360),
      rotationAround(10, 20, 33),
      mul(NESTED_BASE, skewXDeg(20)),
    ]) {
      const document: EditorDocument = {
        canvas: { width: 100, height: 100 },
        shapes: [{
          id: "s1", kind: "rect", x: 0, y: 0, width: 10, height: 10,
          style: createDefaultStyle(),
          transform,
        }],
      };
      const s1 = serializeDocument(document);
      const r = parse(s1);
      expect(serializeDocument(r.document)).toBe(s1);
    }
    // and the near-identity case really omitted the attribute entirely
    const identityDoc: EditorDocument = {
      canvas: { width: 100, height: 100 },
      shapes: [{
        id: "s1", kind: "rect", x: 0, y: 0, width: 10, height: 10,
        style: createDefaultStyle(),
        transform: rotateDeg(360),
      }],
    };
    const s = serializeDocument(identityDoc);
    expect(s).not.toContain("transform=");
    expect(parse(s).document.shapes[0]?.transform).toEqual(IDENTITY_MATRIX);
  });
});

describe("skips.svg — the counted-skip inventory (§4.2)", () => {
  it("2 shapes import; 20 skips with the exact kind inventory", () => {
    const r = parse(SKIPS_SVG);
    expect(r.document.shapes).toHaveLength(2);
    expect(r.document.shapes.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(shapeAt(r.document, 0)).toMatchObject({ kind: "rect", width: 10, height: 10 });
    expect(shapeAt(r.document, 1)).toMatchObject({ kind: "rect", width: 7, height: 7 }); // inside <a>
    expect(r.document.canvas).toEqual({ width: 200, height: 200 });

    expect(r.skipped.count).toBe(20);
    expect(r.skipped.kinds).toEqual({
      text: 1,
      image: 1,
      use: 1,
      defs: 1, // counted once — children are NOT walked
      foreignObject: 1,
      title: 1,
      svg: 1, // nested svg — children NOT walked
      path: 2, // malformed d + absent d
      polygon: 1, // odd coordinate count
      rect: 6, // negative width, garbage width, malformed transform, clip-path, mask, inline clip-path
      polyline: 1, // empty points
      g: 1, // malformed transform — whole subtree skipped, counted once
      mask: 1,
      clipPath: 1,
    });
  });
});
