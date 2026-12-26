// parse.ts tests — full-fidelity import + counted skips (stage S4; §7-S4
// "jsdom parser tests: full primitive fidelity per §4.2, circle→ellipse,
// transform-list import, <g> flattening, skip counting, malformed →
// ParseError"). Runs against jsdom's REAL DOMParser (injected — §4.2), in
// vitest's node environment: the package module itself stays DOM-free.
//
// Proof areas:
//   - typed errors, no leaks (malformed input, non-SVG root, zero shapes,
//     missing/hostile injection, §14 DQ-1/DQ-2 fatal rejects — the ONLY escaping error is SvgParseError)
//   - canvas resolution (viewBox wins; attribute fallback; 800×600 default)
//   - per-kind geometry: all seven source kinds, circle→ellipse, absent
//     attributes → spec initial 0, present-but-invalid → skip, negative
//     extents → skip (spec error), negative coordinates legal
//   - `d` VERBATIM identity through the DOM (§2.1.8 pin)
//   - points separator tolerance (commas/newlines/tabs/whitespace) + the §14 DQ-1/DQ-2 boundary rejects (char-ref control ws; |v|>1e300 rejected, 1e300 accepted)
//   - style: five properties from attributes AND inline declarations,
//     cascade order, invalid-declaration fall-through, opacity clamping,
//     group + root inheritance (§2.1.6 recorded judgments)
//   - transform: every syntax + arities, lists composed left-to-right
//     (geometric pins — reversed composition is distinguishable), malformed
//     → element skipped
//   - <g>/<a> flattening with transform composition + style/fill-rule
//     inheritance; malformed group transform skips the whole subtree
//   - skip counting by tag (the §4.2 toast fuel); dense ids; determinism
//   - compile-time proof that the browser's DOMParser satisfies the
//     injection surface (the S11 wiring needs no cast)

import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import {
  applyToPoint,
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
  type Matrix6,
  type PathShape,
  type RectShape,
  type ShapeKind,
} from "./model";
import {
  parseSvgDocument,
  SvgParseError,
  type SvgDomParserConstructor,
  type SvgParseOptions,
  type SvgParseResult,
} from "./parse";

// jsdom ships no types and the package deliberately does not pull in
// @types/jsdom — the one constructor the parser tests need is typed
// structurally (the package's own injection surface).
const nodeRequire = createRequire(import.meta.url);
const { JSDOM } = nodeRequire("jsdom") as {
  JSDOM: new (html?: string) => {
    readonly window: { readonly DOMParser: SvgDomParserConstructor };
  };
};
const DOM_PARSER: SvgDomParserConstructor = new JSDOM("").window.DOMParser;

function parse(text: string): SvgParseResult {
  return parseSvgDocument(text, { DOMParser: DOM_PARSER });
}

function svgWrap(body: string, rootAttrs = ""): string {
  return `<svg xmlns="http://www.w3.org/2000/svg"${rootAttrs === "" ? "" : ` ${rootAttrs}`}>${body}</svg>`;
}

function shapeAt<K extends ShapeKind>(
  result: SvgParseResult,
  kind: K,
  index = 0,
): Extract<import("./model").Shape, { kind: K }> {
  const matches = result.document.shapes.filter((s) => s.kind === kind);
  const s = matches[index];
  if (s === undefined) {
    throw new Error(`no "${kind}" shape at index ${index}`);
  }
  return s as Extract<import("./model").Shape, { kind: K }>;
}

function transformOf(result: SvgParseResult, kind: ShapeKind = "rect"): Matrix6 {
  const shape = result.document.shapes[0];
  if (shape === undefined || shape.kind !== kind) {
    throw new Error("no first shape of kind");
  }
  return shape.transform;
}

// Compile-time proof for the S11 wiring: the browser's global DOMParser
// (lib.dom) structurally satisfies the injection surface — no cast needed
// at the app boundary. If the surface drifts, the assignment below stops
// compiling (assigning `true` to the resolved conditional type fails when
// it resolves to `false`), and the package typecheck gate catches it.
type BrowserDomParserIsInjectable =
  typeof DOMParser extends SvgDomParserConstructor ? true : false;
const _s11WiringCheck: BrowserDomParserIsInjectable = true;

// Test-purge (2026-12-26): the runtime mirror of the S11 wiring check
// (`expect(_s11WiringCheck).toBe(true)`) was removed as can-fail-never —
// the const above is test-defined, so the assertion can never fail. The
// compile-time proof (the conditional-type assignment) is the real check
// and stays; the package typecheck gate catches any surface drift.

const ONE_RECT = svgWrap(`<rect width="5" height="5"/>`);

describe("typed errors — no leaks (§4.2)", () => {
  it("empty / whitespace input → SvgParseError", () => {
    expect(() => parse("")).toThrow(SvgParseError);
    expect(() => parse("   \n\t ")).toThrow(SvgParseError);
  });

  it("non-XML / malformed XML → SvgParseError (parsererror root rejected)", () => {
    expect(() => parse("hello world")).toThrow(SvgParseError);
    expect(() => parse(`<svg xmlns="http://www.w3.org/2000/svg"><rect`)).toThrow(SvgParseError);
    expect(() => parse(`<svg xmlns="http://www.w3.org/2000/svg"></rect></svg>`)).toThrow(SvgParseError);
  });

  it("non-SVG root (html-wrapped file) → SvgParseError", () => {
    expect(() =>
      parse(`<html><body><svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg></body></html>`),
    ).toThrow(SvgParseError);
  });

  it("zero supported shapes → SvgParseError even when skips were counted", () => {
    expect(() => parse(svgWrap("<text>x</text>"))).toThrow(SvgParseError);
    expect(() => parse(svgWrap(`<rect width="abc" height="5"/>`))).toThrow(SvgParseError);
  });

  it("missing injection → SvgParseError, not a TypeError", () => {
    expect(() =>
      parseSvgDocument(ONE_RECT, {} as unknown as SvgParseOptions),
    ).toThrow(SvgParseError);
    expect(() =>
      parseSvgDocument(ONE_RECT, undefined as never),
    ).toThrow(SvgParseError);
  });

  it("a DOM implementation that THROWS surfaces as SvgParseError", () => {
    const hostile = class {
      parseFromString(): never {
        throw new RangeError("boom");
      }
    };
    expect(() =>
      parseSvgDocument(ONE_RECT, {
        DOMParser: hostile as unknown as SvgDomParserConstructor,
      }),
    ).toThrow(SvgParseError);
  });

  it("a DOM implementation returning no root → SvgParseError", () => {
    const hostile = class {
      parseFromString(): { documentElement: null } {
        return { documentElement: null };
      }
    };
    expect(() =>
      parseSvgDocument(ONE_RECT, {
        DOMParser: hostile as unknown as SvgDomParserConstructor,
      }),
    ).toThrow(SvgParseError);
  });

  it("reasonable nesting depth flattens (500 groups)", () => {
    const deep = svgWrap(
      `${"<g>".repeat(500)}<rect width="1" height="1"/>${"</g>".repeat(500)}`,
    );
    const r = parse(deep);
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.count).toBe(0);
  });

  it("SvgParseError carries its name", () => {
    try {
      parse("");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(SvgParseError);
      expect((err as Error).name).toBe("SvgParseError");
    }
  });
});

describe("canvas resolution (§4.2)", () => {
  it("viewBox wins over width/height attributes", () => {
    const r = parse(
      svgWrap(`<rect width="1" height="1"/>`, `width="100" height="100" viewBox="0 0 400 300"`),
    );
    expect(r.document.canvas).toEqual({ width: 400, height: 300 });
  });

  it("viewBox min-x/min-y are NOT applied (no translate-on-import)", () => {
    const r = parse(
      svgWrap(`<rect width="1" height="1"/>`, `viewBox="-10 -20 100 100"`),
    );
    expect(r.document.canvas).toEqual({ width: 100, height: 100 });
  });

  it("viewBox accepts comma separation", () => {
    const r = parse(svgWrap(`<rect width="1" height="1"/>`, `viewBox="0,0,400,300"`));
    expect(r.document.canvas).toEqual({ width: 400, height: 300 });
  });

  it("invalid viewBox (wrong count / non-positive) → attribute fallback", () => {
    const r1 = parse(svgWrap(`<rect width="1" height="1"/>`, `viewBox="0 0 400" width="640" height="480"`));
    expect(r1.document.canvas).toEqual({ width: 640, height: 480 });
    const r2 = parse(svgWrap(`<rect width="1" height="1"/>`, `viewBox="0 0 0 0" width="640" height="480"`));
    expect(r2.document.canvas).toEqual({ width: 640, height: 480 });
  });

  it("width/height attributes: unitless and px (case-insensitive)", () => {
    const r1 = parse(svgWrap(`<rect width="1" height="1"/>`, `width="640" height="480"`));
    expect(r1.document.canvas).toEqual({ width: 640, height: 480 });
    const r2 = parse(svgWrap(`<rect width="1" height="1"/>`, `width="640px" height="480PX"`));
    expect(r2.document.canvas).toEqual({ width: 640, height: 480 });
  });

  it("per-dimension fallback + the §4.2 default 800×600", () => {
    const r1 = parse(svgWrap(`<rect width="1" height="1"/>`, `width="640"`));
    expect(r1.document.canvas).toEqual({ width: 640, height: 600 });
    const r2 = parse(svgWrap(`<rect width="1" height="1"/>`));
    expect(r2.document.canvas).toEqual({ width: 800, height: 600 });
  });

  it("percent sizes are invalid → default", () => {
    const r = parse(svgWrap(`<rect width="1" height="1"/>`, `width="50%" height="50%"`));
    expect(r.document.canvas).toEqual({ width: 800, height: 600 });
  });
});

describe("per-kind geometry (§4.2)", () => {
  it("rect: attributes read; absent attributes → spec initial 0", () => {
    const r1 = parse(svgWrap(`<rect x="10" y="12.5" width="60.25" height="30"/>`));
    expect(shapeAt(r1, "rect")).toMatchObject({ x: 10, y: 12.5, width: 60.25, height: 30 });
    const r2 = parse(svgWrap("<rect/>"));
    expect(shapeAt(r2, "rect")).toMatchObject({ x: 0, y: 0, width: 0, height: 0 });
  });

  it("rect: negative extent or garbage value → skipped (spec error)", () => {
    const r = parse(
      svgWrap(`<rect width="-5" height="10"/><rect width="abc" height="10"/><rect width="5" height="5"/>`),
    );
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.count).toBe(2);
    expect(r.skipped.kinds).toEqual({ rect: 2 });
  });

  it("rect: negative COORDINATES are legal", () => {
    const r = parse(svgWrap(`<rect x="-10" y="-20" width="5" height="5"/>`));
    expect(shapeAt(r, "rect")).toMatchObject({ x: -10, y: -20 });
    expect(r.skipped.count).toBe(0);
  });

  it("circle → ellipse with rx = ry = r (§4.2 normalization)", () => {
    const r = parse(svgWrap(`<circle cx="10" cy="20" r="30"/>`));
    expect(shapeAt(r, "ellipse")).toMatchObject({ kind: "ellipse", cx: 10, cy: 20, rx: 30, ry: 30 });
    expect(r.document.shapes[0]?.kind).toBe("ellipse");
  });

  it("circle: negative r → skip; absent r → 0", () => {
    const r1 = parse(svgWrap(`<circle r="-1"/><circle r="2"/>`));
    expect(r1.document.shapes).toHaveLength(1);
    expect(r1.skipped.kinds).toEqual({ circle: 1 });
    const r2 = parse(svgWrap("<circle/>"));
    expect(shapeAt(r2, "ellipse")).toMatchObject({ cx: 0, cy: 0, rx: 0, ry: 0 });
  });

  it("ellipse: rx/ry read; negative rx → skip", () => {
    const r1 = parse(svgWrap(`<ellipse cx="1" cy="2" rx="3.5" ry="4.5"/>`));
    expect(shapeAt(r1, "ellipse")).toMatchObject({ cx: 1, cy: 2, rx: 3.5, ry: 4.5 });
    const r2 = parse(svgWrap(`<ellipse rx="-3" ry="4"/><ellipse rx="3" ry="4"/>`));
    expect(r2.document.shapes).toHaveLength(1);
    expect(r2.skipped.kinds).toEqual({ ellipse: 1 });
  });

  it("line: coordinates (negative legal); absent → 0", () => {
    const r1 = parse(svgWrap(`<line x1="-5" y1="2.5" x2="10" y2="20"/>`));
    expect(shapeAt(r1, "line")).toMatchObject({ x1: -5, y1: 2.5, x2: 10, y2: 20 });
    const r2 = parse(svgWrap("<line/>"));
    expect(shapeAt(r2, "line")).toMatchObject({ x1: 0, y1: 0, x2: 0, y2: 0 });
  });

  it("path: d stored VERBATIM — whitespace/case identity through the DOM (§2.1.8)", () => {
    const d = "M1,1  C2.5,3   4,5  6,7  z";
    const r = parse(svgWrap(`<path d="${d}"/>`));
    expect(shapeAt(r, "path").d).toBe(d);
  });

  it("path: d=\"\" is legal (empty command list)", () => {
    const r = parse(svgWrap(`<path d=""/>`));
    expect(shapeAt(r, "path").d).toBe("");
    expect(r.skipped.count).toBe(0);
  });

  it("path: absent d or malformed d → skipped, counted under the tag", () => {
    const r = parse(svgWrap(`<path/><path d="M 0 0 L"/><path d="M0 0 L1 1"/>`));
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.count).toBe(2);
    expect(r.skipped.kinds).toEqual({ path: 2 });
  });

  it("path: fill-rule — attribute, inline declaration, default, invalid → nonzero", () => {
    const r = parse(
      svgWrap(
        `<path d="M0 0" fill-rule="evenodd"/>` +
          `<path d="M0 0" style="fill-rule: EVENODD"/>` +
          `<path d="M0 0"/>` +
          `<path d="M0 0" fill-rule="bogus"/>`,
      ),
    );
    const rules = r.document.shapes
      .filter((s) => s.kind === "path")
      .map((s) => (s as PathShape).fillRule);
    expect(rules).toEqual(["evenodd", "evenodd", "nonzero", "nonzero"]);
  });

  it("polygon/polyline: points tolerant of commas, whitespace, newlines, tabs — literal ws normalizes to space at XML parse; char-ref-smuggled ones REJECT (§14 DQ-1, below)", () => {
    const r = parse(
      svgWrap(`<polygon points="10,10 20 20\n30,40"/><polyline points="1 2,\t3 4, 5 6"/>`),
    );
    expect(shapeAt(r, "polygon").points).toEqual([
      [10, 10],
      [20, 20],
      [30, 40],
    ]);
    expect(shapeAt(r, "polyline").points).toEqual([
      [1, 2],
      [3, 4],
      [5, 6],
    ]);
    expect(r.skipped.count).toBe(0);
  });

  it("polygon/polyline: odd count, garbage, empty, absent → skipped", () => {
    const r = parse(
      svgWrap(
        `<polygon points="1 2 3"/><polygon points="1 2 x"/><polygon points=""/><polygon/>` +
          `<polyline points="1e999 0"/><polygon points="5 5"/>`,
      ),
    );
    // the last one (a single pair) is legal — degenerate per spec
    expect(r.document.shapes).toHaveLength(1);
    expect(shapeAt(r, "polygon").points).toEqual([[5, 5]]);
    expect(r.skipped.count).toBe(5);
    expect(r.skipped.kinds).toEqual({ polygon: 4, polyline: 1 });
  });

  it("source id attributes are NEVER imported — ids are fresh s1, s2, … (§4.2)", () => {
    const r = parse(svgWrap(`<rect id="whatever" width="5" height="5"/><circle id="c2" r="2"/>`));
    expect(r.document.shapes.map((s) => s.id)).toEqual(["s1", "s2"]);
  });

  it("ids are dense — malformed elements burn nothing", () => {
    const r = parse(
      svgWrap(`<rect width="abc"/><rect width="5" height="5"/><path d="oops"/><path d="M0 0 L1 1"/>`),
    );
    expect(r.document.shapes.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(r.skipped.count).toBe(2);
  });

  it("two parses of the same text → deep-equal documents", () => {
    const text = svgWrap(`<rect width="5" height="5"/><circle r="2"/>`);
    expect(parse(text).document).toEqual(parse(text).document);
  });
});

describe("style import (§2.1.6 / §4.2)", () => {
  it("absent paint → the SVG spec initial values (DEFAULT_STYLE)", () => {
    const r = parse(svgWrap(`<rect width="5" height="5"/>`));
    expect(shapeAt(r, "rect").style).toEqual(createDefaultStyle());
  });

  it("presentation attributes: all five properties", () => {
    const r = parse(
      svgWrap(
        `<rect width="5" height="5" fill="#ff0000" stroke="blue" stroke-width="2.5" fill-opacity="0.5" stroke-opacity="0.25"/>`,
      ),
    );
    expect(shapeAt(r, "rect").style).toEqual({
      fill: "#ff0000",
      stroke: "blue",
      strokeWidth: 2.5,
      fillOpacity: 0.5,
      strokeOpacity: 0.25,
    });
  });

  it("fill/stroke 'none' (any case, padded) → null", () => {
    const r = parse(
      svgWrap(`<rect width="5" height="5" fill=" none " stroke="NONE"/>`),
    );
    expect(shapeAt(r, "rect").style).toMatchObject({ fill: null, stroke: null });
  });

  it("inline style declarations import the five properties", () => {
    const r = parse(
      svgWrap(`<rect width="5" height="5" style="fill: #123456; STROKE: red; stroke-width: 3px; fill-opacity: .5; stroke-opacity: 0.25"/>`),
    );
    expect(shapeAt(r, "rect").style).toEqual({
      fill: "#123456",
      stroke: "red",
      strokeWidth: 3,
      fillOpacity: 0.5,
      strokeOpacity: 0.25,
    });
  });

  it("the style attribute outranks presentation attributes (cascade)", () => {
    const r = parse(svgWrap(`<rect width="5" height="5" fill="red" style="fill: blue"/>`));
    expect(shapeAt(r, "rect").style.fill).toBe("blue");
  });

  it("later inline declarations win; !important is stripped", () => {
    const r1 = parse(svgWrap(`<rect width="5" height="5" style="fill: red; fill: green"/>`));
    expect(shapeAt(r1, "rect").style.fill).toBe("green");
    const r2 = parse(svgWrap(`<rect width="5" height="5" fill="red" style="fill: blue !important"/>`));
    expect(shapeAt(r2, "rect").style.fill).toBe("blue");
  });

  it("invalid declarations fall through (no patch) — CSS semantics", () => {
    const r = parse(
      svgWrap(
        `<rect width="5" height="5" fill="" stroke-width="-2" fill-opacity="abc" style="stroke: ; stroke-width: 2em"/>`,
      ),
    );
    expect(shapeAt(r, "rect").style).toEqual(createDefaultStyle());
  });

  it("opacity clamps to [0,1] (spec)", () => {
    const r1 = parse(svgWrap(`<rect width="5" height="5" fill-opacity="1.5" stroke-opacity="-0.5"/>`));
    expect(shapeAt(r1, "rect").style).toMatchObject({ fillOpacity: 1, strokeOpacity: 0 });
    const r2 = parse(svgWrap(`<rect width="5" height="5" style="fill-opacity: 2"/>`));
    expect(shapeAt(r2, "rect").style.fillOpacity).toBe(1);
  });

  it("unknown style properties are ignored (outside the import subset)", () => {
    const r = parse(svgWrap(`<rect width="5" height="5" style="color: red; display: none"/>`));
    expect(shapeAt(r, "rect").style).toEqual(createDefaultStyle());
    expect(r.skipped.count).toBe(0);
  });

  it("group paint inherits into descendants; own declarations win; nesting composes", () => {
    const r = parse(
      svgWrap(
        `<g fill="red" stroke="blue">` +
          `<rect width="1" height="1"/>` +
          `<g style="fill: green">` +
          `<rect width="1" height="1"/>` +
          `<rect width="1" height="1" fill="yellow"/>` +
          "</g>" +
          "</g>",
      ),
    );
    const fills = r.document.shapes
      .filter((s) => s.kind === "rect")
      .map((s) => (s as RectShape).style.fill);
    expect(fills).toEqual(["red", "green", "yellow"]);
    expect(shapeAt(r, "rect").style.stroke).toBe("blue");
  });

  it("the root <svg>'s own paint seeds inheritance", () => {
    const r = parse(svgWrap(`<rect width="1" height="1"/>`, `fill="purple"`));
    expect(shapeAt(r, "rect").style.fill).toBe("purple");
  });

  it("fill-rule inherits from groups (attribute or inline) and overrides per path", () => {
    const r = parse(
      svgWrap(
        `<g fill-rule="evenodd">` +
          `<path d="M0 0"/>` +
          `<path d="M0 0" fill-rule="nonzero"/>` +
          `<g style="fill-rule: evenodd"><path d="M0 0"/></g>` +
          "</g>",
      ),
    );
    const rules = r.document.shapes
      .filter((s) => s.kind === "path")
      .map((s) => (s as PathShape).fillRule);
    expect(rules).toEqual(["evenodd", "nonzero", "evenodd"]);
  });

  it("display/visibility attributes are ignored — the shape still imports", () => {
    const r = parse(svgWrap(`<rect width="5" height="5" display="none" visibility="hidden"/>`));
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.count).toBe(0);
  });
});

describe("transform import (§4.2 — every syntax + lists)", () => {
  const cases: [string, Matrix6][] = [
    ["translate(10 20)", [1, 0, 0, 1, 10, 20]],
    ["translate(5)", [1, 0, 0, 1, 5, 0]],
    ["translate(-1.5 2)", [1, 0, 0, 1, -1.5, 2]],
    ["translate(1e2 0)", [1, 0, 0, 1, 100, 0]],
    ["scale(2)", [2, 0, 0, 2, 0, 0]],
    ["scale(2 3)", [2, 0, 0, 3, 0, 0]],
    ["scale(2,3)", [2, 0, 0, 3, 0, 0]],
    ["skewX(0)", [1, 0, 0, 1, 0, 0]],
    ["skewY(0)", [1, 0, 0, 1, 0, 0]],
    ["matrix(1 2 3 4 5 6)", [1, 2, 3, 4, 5, 6]],
    ["matrix(0.5 0 0 2 10 10)", [0.5, 0, 0, 2, 10, 10]],
    ["translate(10 20) scale(2)", [2, 0, 0, 2, 10, 20]],
    ["", [1, 0, 0, 1, 0, 0]],
    ["   ", [1, 0, 0, 1, 0, 0]],
  ];
  for (const [transform, expected] of cases) {
    it(`transform="${transform}" → exact matrix`, () => {
      const r = parse(svgWrap(`<rect width="1" height="1" transform="${transform}"/>`));
      expect(transformOf(r)).toEqual(expected);
    });
  }

  it("absent transform attribute → identity", () => {
    expect(transformOf(parse(svgWrap(`<rect width="1" height="1"/>`)))).toEqual(IDENTITY_MATRIX);
  });

  it("rotate(90) routes to rotateDeg — exact + geometric pin", () => {
    const r = parse(svgWrap(`<rect width="1" height="1" transform="rotate(90)"/>`));
    expect(transformOf(r)).toEqual(rotateDeg(90));
    const [x, y] = applyToPoint(transformOf(r), 1, 0);
    expect(x).toBeCloseTo(0, 9);
    expect(y).toBeCloseTo(1, 9);
  });

  it("rotate(a cx cy) pivots on the center — fixed point + swept point", () => {
    const r = parse(svgWrap(`<rect width="1" height="1" transform="rotate(90 10 0)"/>`));
    expect(transformOf(r)).toEqual(rotationAround(10, 0, 90));
    const [fx, fy] = applyToPoint(transformOf(r), 10, 0);
    expect(fx).toBeCloseTo(10, 9);
    expect(fy).toBeCloseTo(0, 9);
    const [sx, sy] = applyToPoint(transformOf(r), 20, 0);
    expect(sx).toBeCloseTo(10, 9);
    expect(sy).toBeCloseTo(10, 9);
  });

  it("rotate(a cx) defaults cy to 0", () => {
    const r = parse(svgWrap(`<rect width="1" height="1" transform="rotate(90 10)"/>`));
    expect(transformOf(r)).toEqual(rotationAround(10, 0, 90));
  });

  it("skewX/skewY route to the geometry primitives — exact + geometric pin", () => {
    const rx = parse(svgWrap(`<rect width="1" height="1" transform="skewX(30)"/>`));
    expect(transformOf(rx)).toEqual(skewXDeg(30));
    const [sx, sy] = applyToPoint(transformOf(rx), 0, 5);
    expect(sx).toBeCloseTo(5 * Math.tan((30 * Math.PI) / 180), 9);
    expect(sy).toBeCloseTo(5, 9);
    const ry = parse(svgWrap(`<rect width="1" height="1" transform="skewY(30)"/>`));
    expect(transformOf(ry)).toEqual(skewYDeg(30));
  });

  it("lists compose LEFT-TO-RIGHT — the inner function touches coordinates first", () => {
    const r = parse(svgWrap(`<rect width="1" height="1" transform="rotate(90) translate(10 0)"/>`));
    // translate FIRST: (0,0) → (10,0) → rotate90 → (~0, 10).
    // A reversed composition would give (10, 0) — distinguishable.
    const [x0, y0] = applyToPoint(transformOf(r), 0, 0);
    expect(x0).toBeCloseTo(0, 9);
    expect(y0).toBeCloseTo(10, 9);
    const [x1, y1] = applyToPoint(transformOf(r), 1, 0);
    expect(x1).toBeCloseTo(0, 9);
    expect(y1).toBeCloseTo(11, 9);
  });

  it("a four-function list composes exactly like the geometry fold", () => {
    const r = parse(
      svgWrap(`<rect width="1" height="1" transform="skewY(10) scale(2) translate(3 4) rotate(45 10 10)"/>`),
    );
    // Mirror the parser's left fold through the geometry primitives:
    // acc = mul(acc, fn) left-to-right (mul(a, b) applies b FIRST).
    const expected = mul(
      mul(mul(skewYDeg(10), gScale(2, 2)), gTranslate(3, 4)),
      rotationAround(10, 10, 45),
    );
    expect(transformOf(r)).toEqual(expected);
  });

  it("malformed transforms skip the element — counted, siblings survive", () => {
    const bad = [
      "abc",
      "translate(",
      "translate(1",
      "rotate()",
      "matrix(1 2 3 4 5)",
      "translate(10px 0)",
      "translate(1 2) junk",
      "ROTATE(90)",
      "translate(1e999 0)",
      "foo(1)",
      "translate(1 2 3)",
      "scale()",
    ];
    for (const transform of bad) {
      const r = parse(
        svgWrap(`<rect width="10" height="10" transform="${transform}"/><rect width="5" height="5"/>`),
      );
      expect(r.document.shapes, transform).toHaveLength(1);
      expect(r.skipped.count, transform).toBe(1);
      expect(r.skipped.kinds, transform).toEqual({ rect: 1 });
    }
  });
});

describe("<g>/<a> flattening (§2.1.8)", () => {
  it("nested groups: ancestors compose OUTSIDE the child's own transform", () => {
    const r = parse(
      svgWrap(
        `<g transform="translate(100 100) rotate(30)">` +
          `<g transform="scale(2)">` +
          `<rect width="10" height="10" transform="translate(5 0)"/>` +
          `<rect width="10" height="10"/>` +
          "</g>" +
          "</g>",
      ),
    );
    expect(r.document.shapes).toHaveLength(2);
    const transforms = r.document.shapes.map((s) => s.transform);
    const tOwn = transforms[0];
    const tPlain = transforms[1];
    if (tOwn === undefined || tPlain === undefined) throw new Error("unreachable");

    // plain rect: world = (T100·R30)·S2 — origin fixed at (100,100)
    const [px0, py0] = applyToPoint(tPlain, 0, 0);
    expect(px0).toBeCloseTo(100, 6);
    expect(py0).toBeCloseTo(100, 6);
    // corner (10,10): S2 → (20,20); R30 → (20(c−s), 20(s+c)); T → (+100, +100)
    const c = Math.cos(Math.PI / 6);
    const s30 = Math.sin(Math.PI / 6);
    const [px, py] = applyToPoint(tPlain, 10, 10);
    expect(px).toBeCloseTo(100 + 20 * (c - s30), 6);
    expect(py).toBeCloseTo(100 + 20 * (s30 + c), 6);
    // own translate(5 0) applies FIRST: (0,0) → (5,0) → S2 → (10,0) → R30 → T
    const [ox, oy] = applyToPoint(tOwn, 0, 0);
    expect(ox).toBeCloseTo(100 + 10 * c, 6);
    expect(oy).toBeCloseTo(100 + 10 * s30, 6);
  });

  it("group world matrices match the geometry fold exactly", () => {
    const r = parse(
      svgWrap(
        `<g transform="translate(10 20)"><rect width="1" height="1"/></g>`,
      ),
    );
    expect(transformOf(r)).toEqual(gTranslate(10, 20));
  });

  it("<a> flattens like <g> — transform composes, content imports", () => {
    const r = parse(
      svgWrap(`<a href="https://example.com" transform="translate(10 10)"><rect width="7" height="7"/></a>`),
    );
    expect(r.document.shapes).toHaveLength(1);
    expect(shapeAt(r, "rect")).toMatchObject({ width: 7, height: 7 });
    expect(transformOf(r)).toEqual(gTranslate(10, 10));
    expect(r.skipped.count).toBe(0);
  });

  it("a group with a malformed transform skips its WHOLE subtree (counted once)", () => {
    const r = parse(
      svgWrap(`<g transform="bogus("><rect width="5" height="5"/><text>gone</text></g><rect width="5" height="5"/>`),
    );
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.count).toBe(1);
    expect(r.skipped.kinds).toEqual({ g: 1 });
  });
});

describe("skip counting — the §4.2 toast fuel", () => {
  it("unimported elements are counted by tag", () => {
    const r = parse(
      svgWrap(
        `<text>x</text><image href="a.png"/><use href="#s1"/>` +
          `<defs><rect width="1" height="1"/></defs>` +
          `<foreignObject width="1" height="1"/><title>t</title>` +
          `<svg width="10" height="10"><rect width="1" height="1"/></svg>` +
          `<rect width="5" height="5"/>`,
      ),
    );
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.count).toBe(7);
    expect(r.skipped.kinds).toEqual({
      text: 1,
      image: 1,
      use: 1,
      defs: 1,
      foreignObject: 1,
      title: 1,
      svg: 1,
    });
  });

  it("clip-path/mask references skip; 'none' imports; inline declarations count", () => {
    const r = parse(
      svgWrap(
        `<rect width="10" height="10" clip-path="url(#c)"/>` +
          `<rect width="10" height="10" mask="url(#m)"/>` +
          `<rect width="10" height="10" style="clip-path: url(#c)"/>` +
          `<rect width="10" height="10" clip-path="none" mask="none"/>` +
          `<rect width="10" height="10" style="mask: none"/>`,
      ),
    );
    expect(r.document.shapes).toHaveLength(2);
    expect(r.skipped.count).toBe(3);
    expect(r.skipped.kinds).toEqual({ rect: 3 });
  });

  it("tag matching is case-sensitive (XML): <RECT> skips, <rect> imports", () => {
    const r = parse(svgWrap(`<RECT width="5" height="5"/><rect width="5" height="5"/>`));
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.kinds).toEqual({ RECT: 1 });
  });
});

describe("§14 import-boundary rejects (TODO PC38 — docs/oracles-summary.md §14.1)", () => {
  // The two fatal whole-file rejects, fixture-pinned (the import-surface
  // oracle states them as a law over generated documents). DQ-1: attribute
  // values decoding to contain \t/\n/\r — scanned RAW, pre-trim. DQ-2:
  // finite parsed numbers with |v| > 1e300 — strict >, finiteness-gated.
  // Literal control chars in a source attribute value normalize to space at
  // XML parse (§14.3a, probe-verified) — ONLY char refs (&#9;/&#10;/&#13;)
  // deliver them, which is why every DQ-1 fixture below uses char refs.

  it("DQ-1: smuggled control whitespace in fill/stroke paints rejects the file", () => {
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5" fill="red&#9;"/>`)),
    ).toThrow(SvgParseError);
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5" stroke="&#10;red"/>`)),
    ).toThrow(SvgParseError);
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5" fill="re&#13;ed"/>`)),
    ).toThrow(SvgParseError);
  });

  it("DQ-1: root paint taint rejects — the root's style is read pre-walk", () => {
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5"/>`, `fill="&#10;red"`)),
    ).toThrow(SvgParseError);
  });

  it("DQ-1: the WHOLE style attribute is the surface — prop taint and trimmable value taint reject (raw scan, pre-trim)", () => {
    // The trailing tab trims away in a per-declaration scan; the RAW
    // attribute scan rejects it. "fil&#9;l"/"stroke&#13;" taint the PROP —
    // invisible to a post-trim scan, caught by the raw one.
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5" style="fill: red&#9;"/>`)),
    ).toThrow(SvgParseError);
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5" style="fil&#9;l: red"/>`)),
    ).toThrow(SvgParseError);
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5" style="stroke&#13;: red"/>`)),
    ).toThrow(SvgParseError);
  });

  it("DQ-1: smuggled control whitespace in d and points rejects the file", () => {
    expect(() =>
      parse(svgWrap(`<path d="M0 0&#9;L10 10"/>`)),
    ).toThrow(SvgParseError);
    expect(() => parse(svgWrap(`<polygon points="1&#9;2"/>`))).toThrow(SvgParseError);
  });

  it("DQ-1: a clip-skipped element's style values are still read — taint rejects", () => {
    expect(() =>
      parse(
        svgWrap(`<rect width="5" height="5" clip-path="url(#c)" fill="red&#9;"/>`),
      ),
    ).toThrow(SvgParseError);
  });

  it("DQ-1 scope: taint in never-read positions is invisible — no rejection", () => {
    // A transform-skipped group's subtree is never walked; a clip-skipped
    // element's d is never read (the oracle's GREEN scope pin, fixture form).
    const r = parse(
      svgWrap(
        `<rect width="5" height="5"/>` +
          `<g transform="bogus("><rect width="5" height="5" fill="red&#9;"/></g>` +
          `<path d="M0 0&#9;L10 10" clip-path="url(#c)"/>`,
      ),
    );
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.kinds).toEqual({ g: 1, path: 1 });
  });

  it("DQ-1 scope: numeric surfaces tokenize control ws as ordinary separators — skip, not reject", () => {
    // The model holds no strings from numeric surfaces, so no DQ-1 member is
    // generated there (§14 limits): "1&#9;2" is garbage to the length grammar
    // → the element's recorded invalid/skip verdict stands.
    const r = parse(
      svgWrap(`<rect x="1&#9;2" width="5" height="5"/><rect width="5" height="5"/>`),
    );
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.kinds).toEqual({ rect: 1 });
  });

  it("DQ-2: finite coordinates/extents/radii over 1e300 reject the file — negative too", () => {
    expect(() =>
      parse(svgWrap(`<rect x="1e301" width="5" height="5"/>`)),
    ).toThrow(SvgParseError);
    expect(() => parse(svgWrap(`<circle r="9.9e307"/>`))).toThrow(SvgParseError);
    expect(() =>
      parse(svgWrap(`<rect width="-9.9e307px" height="5"/>`)),
    ).toThrow(SvgParseError);
  });

  it("DQ-2: finite stroke-width over 1e300 rejects the file — negative too (the cap precedes the ≥ 0 rule)", () => {
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5" stroke-width="1e301"/>`)),
    ).toThrow(SvgParseError);
    expect(() =>
      parse(svgWrap(`<rect width="5" height="5" stroke-width="-1e305"/>`)),
    ).toThrow(SvgParseError);
  });

  it("DQ-2: finite points/viewBox tokens over 1e300 reject the file", () => {
    expect(() =>
      parse(svgWrap(`<polyline points="0 0 9.9e307 9.9e307"/>`)),
    ).toThrow(SvgParseError);
    expect(() =>
      parse(svgWrap(`<rect width="1" height="1"/>`, `viewBox="0 0 1e301 300"`)),
    ).toThrow(SvgParseError);
  });

  it("DQ-2: finite root width/height over 1e300 reject the file — negative too, and UNCONDITIONALLY (a winning viewBox does not exempt them)", () => {
    expect(() =>
      parse(svgWrap(`<rect width="1" height="1"/>`, `width="9.9e307"`)),
    ).toThrow(SvgParseError);
    expect(() =>
      parse(svgWrap(`<rect width="1" height="1"/>`, `height="-1e305"`)),
    ).toThrow(SvgParseError);
    expect(() =>
      parse(
        svgWrap(`<rect width="1" height="1"/>`, `viewBox="0 0 400 300" width="1e301"`),
      ),
    ).toThrow(SvgParseError);
  });

  it("DQ-2 boundary: |v| = 1e300 exactly is ACCEPTED — the cap is strict > not ≥", () => {
    const r = parse(svgWrap(`<rect x="1e300" y="-1e300" width="5" height="5"/>`));
    expect(shapeAt(r, "rect")).toMatchObject({ x: 1e300, y: -1e300 });
    const r2 = parse(svgWrap(`<rect width="1" height="1"/>`, `viewBox="0 0 1e300 300"`));
    expect(r2.document.canvas).toEqual({ width: 1e300, height: 300 });
  });

  it("DQ-2: non-finite tokens keep their recorded verdicts — skip, not reject (finiteness gate)", () => {
    // "1e999" parses to Infinity → NOT finite → the cap gate skips it; the
    // element's recorded invalid/skip path stands (the points/transform
    // flavors stay pinned at the old fixtures above).
    const r = parse(
      svgWrap(`<rect x="1e999" width="5" height="5"/><rect width="5" height="5"/>`),
    );
    expect(r.document.shapes).toHaveLength(1);
    expect(r.skipped.kinds).toEqual({ rect: 1 });
  });

  it("DQ-2 scope: d stays VERBATIM — huge numbers in d never reject (§14.2-2: no fmt path)", () => {
    const d = "M0 0 L1e301 1e301";
    const r = parse(svgWrap(`<path d="${d}"/>`));
    expect(shapeAt(r, "path").d).toBe(d);
    expect(r.skipped.count).toBe(0);
  });
});