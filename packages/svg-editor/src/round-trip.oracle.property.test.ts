// round-trip.oracle.property.test.ts — the §4.2 round-trip contract as a LAW
// over the whole editor domain (step 6.8 / PC34; design:
// docs/svg-editor-plan.md §4.1 + §4.2, the S12 closeout wording, and the
// fixture pins in round-trip.test.ts — which STAY, this complements them).
//
// The fixture proof pins the contract on real files; this oracle states the
// same contract as a law over generated documents in the editor-constructible
// domain and checks the pair against an independent model (the round-trip
// contract per round-trip.test.ts's header: string stability, rounding-aware
// semantic equality, `d` identity).
//
// The DOMAIN is the set of documents the editor can legitimately hold. Every
// bound carries an authority (inline below + the law's `authority` field);
// every exclusion is a probed design question recorded in
// docs/oracles-summary.md (DQ-1 control-whitespace char-ref smuggling,
// DQ-2 fmt magnitude overflow, rounding ties, the background one-way seam).

import { createRequire } from "node:module";

import fc from "fast-check";

import {
  differs,
  oracleProperty,
  pass,
  violation,
  type FixedHistory,
  type Observation,
  type Verdict,
} from "@tanstack/oracles";

import type {
  EditorDocument,
  Matrix6,
  Shape,
  Style,
} from "./model";
import {
  parseSvgDocument,
  SvgParseError,
  type SvgDomParserConstructor,
  type SvgParseResult,
} from "./parse";
import { serializeDocument } from "./serialize";

// jsdom ships no types and the package deliberately does not pull in
// @types/jsdom — the one constructor the parser tests need is typed
// structurally (the package's own injection surface), same as parse.test.ts.
const nodeRequire = createRequire(import.meta.url);
const { JSDOM } = nodeRequire("jsdom") as {
  JSDOM: new (html?: string) => {
    readonly window: { readonly DOMParser: SvgDomParserConstructor };
  };
};
const DOM_PARSER: SvgDomParserConstructor = new JSDOM("").window.DOMParser;

// ---------------------------------------------------------------------------
// The model — an independent restatement of the documented normalization.
// §4.1: numbers are rounded to 3 decimals, "the ONLY normalization in the
// pipeline" (serialize.ts header). The model imports NO production code for
// its expected values (ORC-002): the identity matrix and the opacity default
// (Style JSDoc "0–1, default 1"; DEFAULT_STYLE's recorded SVG-initial-values
// judgment) are hardcoded here.
// ---------------------------------------------------------------------------

/** The identity Matrix6 — hardcoded, never imported from production. */
const IDENTITY: Matrix6 = [1, 0, 0, 1, 0, 0];

/**
 * Round to 3 decimals, half-up — §4.1's documented normalization — and
 * normalize -0 to +0: production's fmt emits String(-0) === "0" (serialize.ts
 * header), so the parser can only ever yield +0 for a zero component, and the
 * model must agree (differs() counts -0 against 0).
 */
function round3(value: number): number {
  return Math.round(value * 1000) / 1000 + 0;
}

interface ExpectedStyle {
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  fillOpacity: number;
  strokeOpacity: number;
}

type ExpectedShape =
  | {
      id: string;
      kind: "rect";
      x: number;
      y: number;
      width: number;
      height: number;
      style: ExpectedStyle;
      transform: Matrix6;
    }
  | {
      id: string;
      kind: "ellipse";
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      style: ExpectedStyle;
      transform: Matrix6;
    }
  | {
      id: string;
      kind: "line";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      style: ExpectedStyle;
      transform: Matrix6;
    }
  | {
      id: string;
      kind: "path";
      d: string;
      fillRule: "nonzero" | "evenodd";
      style: ExpectedStyle;
      transform: Matrix6;
    }
  | {
      id: string;
      kind: "polyline";
      points: ReadonlyArray<readonly [number, number]>;
      style: ExpectedStyle;
      transform: Matrix6;
    }
  | {
      id: string;
      kind: "polygon";
      points: ReadonlyArray<readonly [number, number]>;
      style: ExpectedStyle;
      transform: Matrix6;
    };

interface ExpectedDocument {
  canvas: { width: number; height: number };
  shapes: ReadonlyArray<ExpectedShape>;
}

function predictStyle(style: Style): ExpectedStyle {
  const fillOpacity = round3(style.fillOpacity);
  const strokeOpacity = round3(style.strokeOpacity);
  return {
    // Paints survive byte-identical: null → "none" → null (§4.1 explicit,
    // never omitted); strings round-trip through escapeAttr's DOM inverse.
    fill: style.fill,
    stroke: style.stroke,
    strokeWidth: round3(style.strokeWidth),
    // Opacity 1 (after rounding) is OMITTED (§4.1/§2.1.6 omit-the-default)
    // and parse restores the documented default of 1.
    fillOpacity: fillOpacity === 1 ? 1 : fillOpacity,
    strokeOpacity: strokeOpacity === 1 ? 1 : strokeOpacity,
  };
}

function predictTransform(matrix: Matrix6): Matrix6 {
  const rounded: Matrix6 = [
    round3(matrix[0]),
    round3(matrix[1]),
    round3(matrix[2]),
    round3(matrix[3]),
    round3(matrix[4]),
    round3(matrix[5]),
  ];
  // Identity is tested on the ROUNDED components (serialize.ts header:
  // near-identity values — rotate(360)'s 2.4e-16 sin residue — omit too, and
  // stay omitted after a parse→serialize cycle).
  const isIdentity =
    rounded[0] === 1 &&
    rounded[1] === 0 &&
    rounded[2] === 0 &&
    rounded[3] === 1 &&
    rounded[4] === 0 &&
    rounded[5] === 0;
  return isIdentity ? IDENTITY : rounded;
}

function predictPoints(
  points: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> {
  return points.map(([x, y]) => [round3(x), round3(y)]);
}

function predictShape(shape: Shape, id: string): ExpectedShape {
  const style = predictStyle(shape.style);
  const transform = predictTransform(shape.transform);
  switch (shape.kind) {
    case "rect":
      return {
        id,
        kind: "rect",
        x: round3(shape.x),
        y: round3(shape.y),
        width: round3(shape.width),
        height: round3(shape.height),
        style,
        transform,
      };
    case "ellipse":
      return {
        id,
        kind: "ellipse",
        cx: round3(shape.cx),
        cy: round3(shape.cy),
        rx: round3(shape.rx),
        ry: round3(shape.ry),
        style,
        transform,
      };
    case "line":
      return {
        id,
        kind: "line",
        x1: round3(shape.x1),
        y1: round3(shape.y1),
        x2: round3(shape.x2),
        y2: round3(shape.y2),
        style,
        transform,
      };
    case "path":
      // `d` VERBATIM (§2.1.8 / §8.13 landmine) — string identity: no
      // rounding, no normalization, case and relative commands included.
      return {
        id,
        kind: "path",
        d: shape.d,
        fillRule: shape.fillRule,
        style,
        transform,
      };
    case "polyline":
      return { id, kind: "polyline", points: predictPoints(shape.points), style, transform };
    case "polygon":
      return { id, kind: "polygon", points: predictPoints(shape.points), style, transform };
    default: {
      // The v1 union is closed (§3.3 additive-union promise) — fail loudly
      // instead of predicting a phantom shape.
      const exhaustive: never = shape;
      return exhaustive;
    }
  }
}

function predictDocument(document: EditorDocument): ExpectedDocument {
  return {
    canvas: {
      width: round3(document.canvas.width),
      height: round3(document.canvas.height),
    },
    // ids are REASSIGNED canonically on import (§4.1; the id factory in
    // model.ts, nextId() in parse.ts) — document order = z-order (§2.1.5).
    shapes: document.shapes.map((shape, index) =>
      predictShape(shape, `s${index + 1}`),
    ),
  };
}

/** What the model owes: the imported document, or the documented rejection. */
type Expected =
  | { rejects: false; document: ExpectedDocument }
  | { rejects: true };

// ---------------------------------------------------------------------------
// The grammar — the editor-constructible domain. Every bound carries an
// authority; every exclusion is a recorded design question (summary doc).
// ---------------------------------------------------------------------------

/**
 * Magnitude cap (DQ-2): fmt's ×1000 overflows to Infinity above ~1.8e305 and
 * emits an unparseable `x="Infinity"`. The parser accepts finite values up to
 * Number.MAX_VALUE (parseLengthValue's only guard is finiteness), so
 * pathological files are reachable — recorded as a design question, excluded
 * from the grammar.
 */
const MAX_MAGNITUDE = 1e300;

/**
 * Rounding ties (x × 1000 exactly .5): no authority states the tie direction
 * (§4.1 says "rounded to 3 decimals", silent on ties) — the grammar excludes
 * tie inputs so the law claims only documented behavior.
 */
function isRoundingTie(value: number): boolean {
  return Math.abs(value * 1000 - Math.trunc(value * 1000)) === 0.5;
}

/**
 * Finite |value| ≤ 1e300, no rounding ties (-0 allowed — it normalizes).
 * noNaN: true is REQUIRED, not cosmetic: fast-check's constrained fc.double
 * still emits NaN (~0.13% of samples, probed) because NaN is unordered and
 * slips past the min/max bounds, and the tie filter lets it through — a NaN
 * coordinate serializes to the literal "NaN", which parsePointsValue rejects,
 * so the law would "violate" on a value that is not in the domain (the
 * statement says FINITE coordinates). Fixed by excluding NaN at generation.
 */
const magnitudeSafe = fc
  .double({ min: -MAX_MAGNITUDE, max: MAX_MAGNITUDE, noNaN: true })
  .filter((value) => !isRoundingTie(value));

/**
 * Non-negative extents/radii/stroke-widths: the UI clamps (GEOMETRY_SIZE_MIN
 * = 0, STROKE_WIDTH_MIN = 0 — PropertiesPanel.tsx), creation normalizes
 * (select-tool.ts:200 Math.abs), geometry.ts:217-232 normalizes defensively
 * ("negative radii are invalid SVG"), and the parser rejects negatives (spec
 * error → element skipped / declaration ignored).
 */
const nonNegative = magnitudeSafe.filter((value) => value >= 0);

/**
 * Opacity ∈ [0,1] (Style JSDoc "0–1, default 1"): the UI clamps 0–100
 * integer percent → ratio (PropertiesPanel.tsx commitOpacity); the parser
 * clamps out-of-range per spec (parse.ts) — but out-of-range is not
 * editor-constructible, so the grammar stays inside [0,1].
 */
const opacity = fc.oneof(
  fc.constantFrom(0, 1),
  fc
    .integer({ min: 0, max: 100 })
    .map(
      (percent) => percent / 100,
      (value: unknown) => {
        if (typeof value !== "number") throw new Error("not a percent ratio");
        const percent = Math.round(value * 100);
        if (percent / 100 !== value || percent < 0 || percent > 100) {
          throw new Error("not a percent ratio");
        }
        return percent;
      },
    ),
  fc.double({ min: 0, max: 1, noNaN: true }).filter((value) =>
    !isRoundingTie(value),
  ),
);

/**
 * Paints: null → "none" (explicit, never omitted — §4.1 recorded judgment:
 * omission would lie, the SVG initial fill is BLACK). Strings survive
 * byte-identical through escapeAttr's DOM inverse — including XML special
 * chars (probed stable) and internal spaces (probed stable). EXCLUDED:
 * control whitespace (DQ-1: XML attribute-value normalization breaks byte
 * identity — reachable only via char-ref smuggling) and leading/trailing
 * space (parse.ts:441 trims — documented CSS semantics; the UI never
 * produces those, and import trims before the model ever sees them).
 *
 * The constantFrom enumeration is the realistic-paint set the fixed histories
 * pin (hex, named colors, currentColor, url()) plus the adversarial chars
 * escapeAttr must handle; the rgb()/rgba() branches generate the picker's
 * output. Every map carries an unmapper so fixed histories shrink.
 */
const paintString = fc.oneof(
  fc.constantFrom(
    "#000000",
    "#ff0000",
    "#00ff00",
    "#A1B2C3",
    "red",
    "blue",
    "currentColor",
    "url(#grad1)",
    "a&b",
    "a<b",
    'a"b',
    "a>b",
    "a'b",
  ),
  fc
    .tuple(
      fc.integer({ min: 0, max: 255 }),
      fc.integer({ min: 0, max: 255 }),
      fc.integer({ min: 0, max: 255 }),
    )
    .map(
      ([r, g, b]) => `rgb(${r}, ${g}, ${b})`,
      (value: unknown) => {
        if (typeof value !== "string") throw new Error("not an rgb paint");
        const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
        if (match === null) throw new Error("not an rgb paint");
        const parts = [Number(match[1]), Number(match[2]), Number(match[3])];
        if (
          parts.some((part) => part > 255) ||
          `rgb(${parts.join(", ")})` !== value
        ) {
          throw new Error("not an rgb paint");
        }
        return parts as [number, number, number];
      },
    ),
  fc
    .tuple(
      fc.integer({ min: 0, max: 255 }),
      fc.integer({ min: 0, max: 255 }),
      fc.integer({ min: 0, max: 255 }),
      fc.integer({ min: 0, max: 100 }),
    )
    .map(
      ([r, g, b, alpha]) => `rgba(${r}, ${g}, ${b}, ${alpha / 100})`,
      (value: unknown) => {
        if (typeof value !== "string") throw new Error("not an rgba paint");
        const match = /^rgba\((\d+), (\d+), (\d+), (\d+(?:\.\d+)?)\)$/.exec(
          value,
        );
        if (match === null) throw new Error("not an rgba paint");
        const r = Number(match[1]);
        const g = Number(match[2]);
        const b = Number(match[3]);
        const alpha = Number(match[4]);
        const alphaPercent = Math.round(alpha * 100);
        if (
          r > 255 ||
          g > 255 ||
          b > 255 ||
          alphaPercent / 100 !== alpha ||
          alphaPercent < 0 ||
          alphaPercent > 100 ||
          `rgba(${r}, ${g}, ${b}, ${alpha / 100})` !== value
        ) {
          throw new Error("not an rgba paint");
        }
        return [r, g, b, alphaPercent];
      },
    ),
);
const paint = fc.oneof(fc.constant(null), paintString);

/**
 * stroke-width ∈ [0, ∞): the UI clamps edits to [0, 24]
 * (STROKE_WIDTH_MIN/MAX), but import has no upper bound (the parser accepts
 * any n ≥ 0 — parse.ts:448-452), so stroke-width="100" in a file is
 * editor-reachable. 0 is stable (probed).
 */
const strokeWidth = fc.oneof(fc.constantFrom(0, 1, 24), nonNegative);

/**
 * Canvas: finite ≥ 0. The reducer clamps edits to [16, 8192] (CANVAS_MIN/MAX
 * "enforced by the reducer" — model.ts; clampCanvasSize — commands.ts);
 * import does NOT clamp (resolveCanvas's recorded §5.2 note); negatives are
 * unreachable (the parser falls back to the default, the reducer clamps).
 */
const canvasSize = fc.oneof(fc.integer({ min: 0, max: 8192 }), nonNegative);

/**
 * Transforms: any finite Matrix6, plus the documented corner cases — exact
 * identity (attribute omitted), rotate(360)'s 2.4e-16 residue (near-identity
 * — serialize.ts header: omits too, and stays omitted), irrational
 * rotate(45) (rounding path), huge components (1e20 — probed stable).
 */
const transform = fc.oneof(
  fc.constant(IDENTITY),
  fc.constant(
    [
      Math.cos(Math.PI / 4),
      Math.sin(Math.PI / 4),
      -Math.sin(Math.PI / 4),
      Math.cos(Math.PI / 4),
      0,
      0,
    ] as Matrix6,
  ),
  fc.constant(
    [
      Math.cos(2 * Math.PI),
      Math.sin(2 * Math.PI),
      -Math.sin(2 * Math.PI),
      Math.cos(2 * Math.PI),
      0,
      0,
    ] as Matrix6,
  ),
  fc.constant([1e20, 0, 0, 1e20, 0, 0] as Matrix6),
  fc.tuple(
    magnitudeSafe,
    magnitudeSafe,
    magnitudeSafe,
    magnitudeSafe,
    magnitudeSafe,
    magnitudeSafe,
  ),
);

/**
 * Path `d`: VALID SVG path data (import validates with parsePath —
 * parse.ts:657-668, so every imported `d` parses), built from 3-decimal grid
 * coordinates so String() never emits exponent form (probed), space-separated
 * only (no control whitespace — DQ-1), mixing absolute/relative commands and
 * both fill-rules. Valid path data cannot contain XML special chars (they
 * are not path grammar), so escapeAttr's & < > " escaping set is a defense
 * for `d` that import can never produce — a `d` carrying e.g. a comment or
 * an ampersand is rejected as a shape (probed: parsePath throws, the parser
 * skips the element).
 *
 * Every `.map` carries an unmapper: the framework requires fixed histories
 * to be take-back-able (`canShrinkWithoutContext`) so they shrink like
 * generated ones, and a `.map` without an unmapper takes no value back.
 */

/** The generated-path format: build the `d` string from its source tuple. */
function buildPathD(
  x: number,
  y: number,
  segments: number,
  closed: boolean,
): string {
  let d = `M ${x} ${y}`;
  for (let i = 0; i < segments; i += 1) {
    const command = i % 4;
    if (command === 0) d += ` L ${x} ${y}`;
    else if (command === 1) d += ` H ${x}`;
    else if (command === 2) d += ` V ${y}`;
    else d += ` l ${x} ${y}`;
  }
  return closed ? `${d} Z` : d;
}

/**
 * The inverse of buildPathD — the unmapper for the generated branch. Throws
 * for anything the generator cannot emit; the re-render check makes the
 * inversion exact, so shrinking stays inside the generated language.
 */
function unmapPathD(value: unknown): [number, number, number, boolean] {
  if (typeof value !== "string") throw new Error("not generated path data");
  let rest = value;
  let closed = false;
  if (rest.endsWith(" Z")) {
    closed = true;
    rest = rest.slice(0, -2);
  }
  const tokens = rest.split(" ");
  if (tokens.length < 3 || tokens[0] !== "M") {
    throw new Error("not generated path data");
  }
  const x = Number(tokens[1]);
  const y = Number(tokens[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("not generated path data");
  }
  let segments = 0;
  for (let i = 3; i < tokens.length; ) {
    const command = tokens[i];
    if (command === "L" || command === "l") i += 3;
    else if (command === "H" || command === "V") i += 2;
    else throw new Error("not generated path data");
    segments += 1;
  }
  if (buildPathD(x, y, segments, closed) !== value) {
    throw new Error("not generated path data");
  }
  return [x, y, segments, closed];
}

/**
 * Corner `d` forms the generator cannot emit — comma separators, the
 * lowercase m/l/h/v commands, and the Q/T/C/S/A command set — pinned as
 * grammar constants (fc.constantFrom takes primitives back) so the fixed
 * "path command soup" and "all six kinds" histories are take-back-able.
 * The framework's rule: a dimension the grammar lacks belongs in the grammar
 * or in the stated limits — these forms ARE the grammar's pinned corners.
 */
const PATH_D_CORNER_FORMS = [
  "M10,10 L 20 20 h 5 v 5 L-3.5,-2 Z",
  "M 0 0 Q 5 10 10 0 T 20 0 C 1 2 3 4 5 6 S 7 8 9 10 A 5 5 0 0 1 15 5 z",
  "m 10 10 l 5 5 l -5 5 z",
] as const;

const pathCoord = fc.integer({ min: -100000, max: 100000 }).map(
  (k) => k / 1000,
  (value: unknown) => {
    if (typeof value !== "number") throw new Error("not a grid coordinate");
    const k = Math.round(value * 1000);
    if (k / 1000 !== value || k < -100000 || k > 100000) {
      throw new Error("not a grid coordinate");
    }
    return k;
  },
);
const pathD = fc.oneof(
  fc
    .tuple(pathCoord, pathCoord, fc.integer({ min: 0, max: 5 }), fc.boolean())
    .map(
      ([x, y, segments, closed]) => buildPathD(x, y, segments, closed),
      (value: unknown) => unmapPathD(value),
    ),
  fc.constantFrom(...PATH_D_CORNER_FORMS),
);

/**
 * points: 1–8 pairs of finite magnitudes (parsePointsValue is tolerant of
 * whitespace/comma separation; serialize emits "x,y x,y"; probed stable
 * including negatives and 4-decimals).
 */
const points = fc.array(fc.tuple(magnitudeSafe, magnitudeSafe), {
  minLength: 1,
  maxLength: 8,
});

/**
 * ids: canonical s1..sN (the id factory — model.ts; add-shape refuses
 * duplicates — commands.ts:206-212) OR arbitrary strings (a tampered draft's
 * ids pass the documented LIGHT validator — persistence.ts isEditorDocument
 * checks `typeof id === "string"` and nothing else, so any string — including
 * non-ASCII — is in the domain; and ids are never serialized, so parse
 * reassigns them regardless of what the document carries). The string branch
 * is full-Unicode graphemes (fc.string defaults to ASCII, which would reject
 * the "ünïcøde" corner) — probed take-back-able.
 */
const shapeId = fc.oneof(
  fc.integer({ min: 1, max: 24 }).map(
    (n) => `s${n}`,
    (value: unknown) => {
      if (typeof value !== "string") throw new Error("not a canonical id");
      const match = /^s(\d{1,2})$/.exec(value);
      const n = match === null ? Number.NaN : Number(match[1]);
      if (n < 1 || n > 24 || `s${n}` !== value) {
        throw new Error("not a canonical id");
      }
      return n;
    },
  ),
  fc.string({ maxLength: 12, unit: "grapheme" }),
);

const style = fc.record({
  fill: paint,
  stroke: paint,
  strokeWidth,
  fillOpacity: opacity,
  strokeOpacity: opacity,
});

const shape: fc.Arbitrary<Shape> = fc.oneof(
  fc.record({
    id: shapeId,
    kind: fc.constant("rect" as const),
    x: magnitudeSafe,
    y: magnitudeSafe,
    width: nonNegative,
    height: nonNegative,
    style,
    transform,
  }),
  fc.record({
    id: shapeId,
    kind: fc.constant("ellipse" as const),
    cx: magnitudeSafe,
    cy: magnitudeSafe,
    rx: nonNegative,
    ry: nonNegative,
    style,
    transform,
  }),
  fc.record({
    id: shapeId,
    kind: fc.constant("line" as const),
    x1: magnitudeSafe,
    y1: magnitudeSafe,
    x2: magnitudeSafe,
    y2: magnitudeSafe,
    style,
    transform,
  }),
  fc.record({
    id: shapeId,
    kind: fc.constant("path" as const),
    d: pathD,
    fillRule: fc.constantFrom("nonzero" as const, "evenodd" as const),
    style,
    transform,
  }),
  fc.record({
    id: shapeId,
    kind: fc.constant("polyline" as const),
    points,
    style,
    transform,
  }),
  fc.record({
    id: shapeId,
    kind: fc.constant("polygon" as const),
    points,
    style,
    transform,
  }),
);

/**
 * The document: canvas + 0–6 shapes. NO background key — the background is
 * a one-way seam (serialize EMITS it, 6.14f decision; parse never
 * reconstructs it — model.ts/serialize.ts recorded), so a background-carrying
 * document cannot satisfy the round-trip law by construction (DQ-0). 0 shapes
 * is IN the generated language (minLength 0): the empty document is the
 * documented SvgParseError rejection contract, the model predicts the
 * rejection, and a fixed history pins it — so the array must take `[]` back.
 */
const editorDocument: fc.Arbitrary<EditorDocument> = fc.record({
  canvas: fc.record({ width: canvasSize, height: canvasSize }),
  shapes: fc.array(shape, { minLength: 0, maxLength: 6 }),
});

// ---------------------------------------------------------------------------
// Fixed histories — the deterministic corners the generated space may miss.
// ---------------------------------------------------------------------------

const defaultStyle = {
  fill: "#000000",
  stroke: null,
  strokeWidth: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
} satisfies Style;

const fixed: ReadonlyArray<FixedHistory<EditorDocument>> = [
  {
    name: "single canonical rect",
    history: {
      canvas: { width: 800, height: 600 },
      shapes: [
        {
          id: "s1",
          kind: "rect",
          x: 0,
          y: 0,
          width: 100,
          height: 50,
          style: { ...defaultStyle, fill: "#ff0000", strokeWidth: 2 },
          transform: [1, 0, 0, 1, 0, 0],
        },
      ],
    },
  },
  {
    name: "all six kinds in z-order",
    history: {
      canvas: { width: 400, height: 300 },
      shapes: [
        {
          id: "s1",
          kind: "rect",
          x: -10.5,
          y: 0,
          width: 20,
          height: 10,
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s2",
          kind: "ellipse",
          cx: 0,
          cy: 0,
          rx: 7.25,
          ry: 7.25,
          style: { ...defaultStyle, stroke: "blue", strokeWidth: 1.5 },
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s3",
          kind: "line",
          x1: -20,
          y1: -20,
          x2: 30,
          y2: 40,
          style: { ...defaultStyle, fill: null },
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s4",
          kind: "path",
          d: "M10,10 L 20 20 h 5 v 5 L-3.5,-2 Z",
          fillRule: "nonzero",
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s5",
          kind: "polyline",
          points: [
            [0, 0],
            [1.5, -2.25],
            [3, 0],
          ],
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s6",
          kind: "polygon",
          points: [
            [0, 0],
            [10, 0],
            [10, 10],
          ],
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
      ],
    },
  },
  {
    name: "non-canonical and duplicate ids",
    history: {
      canvas: { width: 300, height: 200 },
      shapes: [
        {
          id: "abc",
          kind: "rect",
          x: 0,
          y: 0,
          width: 5,
          height: 5,
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "",
          kind: "ellipse",
          cx: 1,
          cy: 1,
          rx: 2,
          ry: 2,
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s9",
          kind: "line",
          x1: 0,
          y1: 0,
          x2: 1,
          y2: 1,
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "ünïcøde",
          kind: "rect",
          x: 2,
          y: 2,
          width: 3,
          height: 3,
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "dup",
          kind: "rect",
          x: 4,
          y: 4,
          width: 5,
          height: 5,
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "dup",
          kind: "rect",
          x: 6,
          y: 6,
          width: 7,
          height: 7,
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
      ],
    },
  },
  {
    name: "path command soup — case and commas preserved verbatim",
    history: {
      canvas: { width: 200, height: 200 },
      shapes: [
        {
          id: "s1",
          kind: "path",
          d: "M 0 0 Q 5 10 10 0 T 20 0 C 1 2 3 4 5 6 S 7 8 9 10 A 5 5 0 0 1 15 5 z",
          fillRule: "evenodd",
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s2",
          kind: "path",
          d: "m 10 10 l 5 5 l -5 5 z",
          fillRule: "nonzero",
          style: defaultStyle,
          transform: [1, 0, 0, 1, 0, 0],
        },
      ],
    },
  },
  {
    name: "near-identity transform residue (rotate 360)",
    history: {
      canvas: { width: 100, height: 100 },
      shapes: [
        {
          id: "s1",
          kind: "rect",
          x: 1,
          y: 1,
          width: 10,
          height: 10,
          style: defaultStyle,
          transform: [
            Math.cos(2 * Math.PI),
            Math.sin(2 * Math.PI),
            -Math.sin(2 * Math.PI),
            Math.cos(2 * Math.PI),
            0,
            0,
          ],
        },
      ],
    },
  },
  {
    name: "zero extents, zero stroke-width, opacity extremes",
    history: {
      canvas: { width: 100, height: 100 },
      shapes: [
        {
          id: "s1",
          kind: "rect",
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          style: {
            fill: null,
            stroke: "#00ff00",
            strokeWidth: 0,
            fillOpacity: 0,
            strokeOpacity: 1,
          },
          transform: [1, 0, 0, 1, 0, 0],
        },
        {
          id: "s2",
          kind: "ellipse",
          cx: 5,
          cy: 5,
          rx: 0,
          ry: 0,
          style: {
            fill: "blue",
            stroke: null,
            strokeWidth: 24,
            fillOpacity: 1,
            strokeOpacity: 0,
          },
          transform: [1, 0, 0, 1, 0, 0],
        },
      ],
    },
  },
  {
    name: "empty document — the documented rejection",
    history: {
      canvas: { width: 400, height: 300 },
      shapes: [],
    },
  },
];

// ---------------------------------------------------------------------------
// The oracle — law, model, driver, check, calibrations.
// ---------------------------------------------------------------------------

const LOSS_LAW = "lossless within the documented normalization";
const COMPLETENESS_LAW = "an in-domain import skips nothing";
const STABILITY_LAW = "re-serialization is string-stable";
const REJECTION_LAW = "a shapeless document is rejected with SvgParseError";

type ParseObservation =
  | ({ ok: true } & SvgParseResult)
  | { ok: false; name: string; message: string };

function parseObservationOf(
  observations: ReadonlyArray<Observation>,
): ParseObservation | undefined {
  return observations.find(
    (observation) => observation.checkpoint === "parse",
  )?.value as ParseObservation | undefined;
}

function observationValue(observations: ReadonlyArray<Observation>, checkpoint: string) {
  return observations.find(
    (observation) => observation.checkpoint === checkpoint,
  )?.value;
}

oracleProperty({
  id: "svg-document-round-trip",
  law: {
    statement:
      "For every editor document D in the round-trip domain — 0–6 shapes of the " +
      "six supported kinds, ids canonical or arbitrary strings, finite coordinates " +
      "(|components| ≤ 1e300, no rounding ties), non-negative extents/radii/" +
      "stroke-widths, opacities in [0,1], paints null or trimmed control-free " +
      "strings, path data that is valid SVG path syntax without control " +
      "whitespace, canvas finite ≥ 0, no background: serializeDocument(D) yields " +
      "a well-formed plain-SVG string S1; parseSvgDocument(S1) succeeds, skipping " +
      "nothing, and yields a document E such that (a) ids are canonical s1..sN in " +
      "document order; (b) every serialized number equals D's rounded to 3 " +
      "decimals (half-up; -0 normalized to 0); (c) path `d` and paints are " +
      "byte-identical; (d) identity transforms and opacity-1 attributes (omitted " +
      "per §4.1) come back as identity/1; (e) z-order and canvas survive; and " +
      "serializeDocument(E) === S1 exactly. A shapeless document (0 shapes) is " +
      "rejected with SvgParseError.",
    authority:
      "docs/svg-editor-plan.md §4.1 (plain-SVG output; 3-decimal rounding as the " +
      "ONLY normalization; omit-the-default) + §4.2 (full import fidelity for the " +
      "supported subset; counted skips) + the S12 closeout's §4.2 round-trip " +
      "wording; src/round-trip.test.ts's pinned three-point contract (string " +
      "stability, rounding-aware semantic equality, `d` identity); the recorded " +
      "headers of src/serialize.ts (output rules, escape rationale, " +
      "well-formedness assumption), src/parse.ts (grammar, skip/clamp rules, " +
      "error contract), src/model.ts (opacity 0–1 JSDoc, CANVAS_MIN/MAX, id " +
      "factory, DEFAULT_STYLE), src/commands.ts (clampCanvasSize, duplicate-id " +
      "refusal), src/persistence.ts (the light draft validator); " +
      "src/ui/PropertiesPanel.tsx (opacity/stroke-width/size clamps); " +
      "src/tools/select-tool.ts:200 + src/geometry.ts:217-232 (non-negative " +
      "extents).",
    limits:
      "Not established: (DQ-0) background is a one-way seam — serialize EMITS it " +
      "(6.14f decision) and parse never reconstructs it (model.ts/serialize.ts " +
      "recorded) — so in-domain documents carry none; (DQ-1) control whitespace " +
      "in `d`/paints reaches the model only via char-ref smuggling (e.g. " +
      "d=\"M 0 0&#xD;L 10 10\") and then breaks byte-identity on " +
      "export→reimport (XML attribute-value normalization) — REJECTED AT IMPORT " +
      "since TODO PC38 (parse.ts fails the whole file with SvgParseError on any " +
      "attribute value decoding to contain \\t/\\n/\\r — raw, pre-trim; " +
      "docs/oracles-summary.md §14.1), so this domain's control-free strings " +
      "can never meet the reject; (DQ-2) magnitudes above ~1.8e305 overflow " +
      "fmt's ×1000 to Infinity, emitting an unparseable \"Infinity\" — REJECTED " +
      "AT IMPORT since TODO PC38: parse.ts fails the whole file on any parsed " +
      "finite number with |v| > 1e300 (the grammar's provably-safe cap — strict " +
      ">, finiteness-gated; `d` stays verbatim, no fmt path — §14.1 + " +
      "interpretation 2), so this domain's |components| ≤ 1e300 matches the " +
      "parser's boundary exactly; (3) rounding ties " +
      "(x×1000 exactly .5): no authority states the tie direction — excluded " +
      "from the grammar; (4) values the editor cannot construct (negative " +
      "extents/radii, stroke-width < 0, opacity outside [0,1], negative canvas, " +
      "empty paint, malformed `d`) are governed by the parser's documented " +
      "skip/clamp/fallback rules — probed and recorded in " +
      "docs/oracles-summary.md, not by this law; (5) tampered drafts beyond the " +
      "documented light validator are outside the domain; (6) the model predicts " +
      "the imported DOCUMENT and the string self-consistency — it does not " +
      "restate the serializer's byte layout (the fixture pins in " +
      "round-trip.test.ts own that); (7) the GENERATED `d` branch emits only " +
      "M/L/H/V/l + optional Z on a 3-decimal grid — the corner forms the fixed " +
      "histories pin (comma separators, lowercase m/l/h/v, and the Q/T/C/S/A " +
      "command set) are grammar constants, not generated, so the generator does " +
      "not explore arbitrary mixes of those commands.",
  },
  histories: {
    arbitrary: editorDocument,
    runs: 40,
    fixedSeeds: [1],
    fixed,
  },
  model: (plan): Expected => {
    if (plan.shapes.length === 0) return { rejects: true };
    return { rejects: false, document: predictDocument(plan) };
  },
  driver: (plan, observe) => {
    const serialized = serializeDocument(plan);
    observe("serialize", serialized);
    try {
      const result = parseSvgDocument(serialized, { DOMParser: DOM_PARSER });
      observe("parse", {
        ok: true,
        document: result.document,
        skipped: result.skipped,
      } satisfies ParseObservation);
      observe("reserialize", serializeDocument(result.document));
    } catch (error) {
      observe("parse", {
        ok: false,
        name:
          error instanceof SvgParseError ? "SvgParseError" : "UnexpectedError",
        message: error instanceof Error ? error.message : String(error),
      } satisfies ParseObservation);
      observe("reserialize", null);
    }
  },
  check: (plan, observations, expected): Verdict => {
    const parseObs = parseObservationOf(observations);
    if (expected.rejects) {
      if (parseObs?.ok === true) {
        return violation(
          "parse-rejection",
          "the shapeless document was accepted",
          REJECTION_LAW,
          { actual: parseObs, expected },
        );
      }
      return (
        differs(
          "parse-error-name",
          REJECTION_LAW,
          parseObs?.name,
          "SvgParseError",
        ) ?? pass
      );
    }
    if (parseObs?.ok !== true) {
      return violation(
        "parse-succeeded",
        "the in-domain document failed to import",
        LOSS_LAW,
        { actual: parseObs, expected: expected.document },
      );
    }
    return (
      differs("imported-document", LOSS_LAW, parseObs.document, expected.document) ??
      differs("skipped", COMPLETENESS_LAW, parseObs.skipped, {
        count: 0,
        kinds: {},
      }) ??
      differs(
        "string-stability",
        STABILITY_LAW,
        observationValue(observations, "reserialize"),
        observationValue(observations, "serialize"),
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "a doctored imported document is rejected",
      law: LOSS_LAW,
      history: { fixed: "single canonical rect" },
      corrupt: (trace) =>
        trace.map((observation) => {
          const value = observation.value as ParseObservation;
          if (observation.checkpoint !== "parse" || value.ok !== true) {
            return observation;
          }
          const shapes = value.document.shapes.map((candidate, index) =>
            index === 0 ? { ...candidate, id: "MUTANT" } : candidate,
          );
          return {
            ...observation,
            value: { ...value, document: { ...value.document, shapes } },
          };
        }),
    },
    {
      name: "a skipped element is rejected",
      law: COMPLETENESS_LAW,
      history: { fixed: "single canonical rect" },
      corrupt: (trace) =>
        trace.map((observation) => {
          const value = observation.value as ParseObservation;
          if (observation.checkpoint !== "parse" || value.ok !== true) {
            return observation;
          }
          return {
            ...observation,
            value: {
              ...value,
              skipped: { count: 1, kinds: { rect: 1 } },
            },
          };
        }),
    },
    {
      name: "an unstable re-serialization is rejected",
      law: STABILITY_LAW,
      history: { fixed: "single canonical rect" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "reserialize" &&
          typeof observation.value === "string"
            ? { ...observation, value: `${observation.value} ` }
            : observation,
        ),
    },
    {
      name: "a false acceptance of the empty document is rejected",
      law: REJECTION_LAW,
      history: { fixed: "empty document — the documented rejection" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "parse") return observation;
          const value = observation.value as ParseObservation;
          if (value.ok !== false) return observation;
          return {
            ...observation,
            value: {
              ok: true,
              document: { canvas: { width: 1, height: 1 }, shapes: [] },
              skipped: { count: 0, kinds: {} },
            },
          };
        }),
    },
  ],
  owns: ["src/serialize.ts", "src/parse.ts"],
});
