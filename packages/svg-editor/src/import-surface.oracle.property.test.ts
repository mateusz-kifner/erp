// import-surface.oracle.property.test.ts — the SVG IMPORT SURFACE (arbitrary
// SVG documents) as a LAW over generated trees (step PC35; the second oracle
// PC34 proposed in docs/oracles-summary.md §9.5: "A second oracle owning
// parse.ts over a generated arbitrary-SVG domain (independent of serialize's
// output shape) would drive those gaps" — the §5.3–5.4 gaps: non-matrix
// transforms, viewBox, clip/mask, !important, defensive paths).
//
// The round-trip oracle owns the EDITOR-CONSTRUCTIBLE domain (serialize's
// output shape); this oracle owns the IMPORT surface — SVGs the editor did
// not write: every supported and unsupported tag, presentation attributes +
// inline declarations, transform lists, group flattening, skip accounting,
// canvas resolution, and the error contract. The fixture pins in parse.test.ts
// STAY (each fixed history below cites its fixture); this oracle states the
// same laws over generated documents and checks the pair against an
// independent model (ORC-002: the model imports no production code — every
// rule is restated from the recorded authorities, and the calibrations prove
// the check is falsifiable).
//
// DOMAIN: document TREES behind the INJECTED DOMParser (§4.2 — the injection
// surface is part of parse.ts's documented API: parse.ts reads only
// tagName/getAttribute/children/documentElement, parse.ts:134-157, the
// structural SvgXmlElement interface). The driver's stub implements that
// surface EXACTLY (Map lookup — exact, case-sensitive; element-only children);
// the real-DOMParser path is pinned by parse.test.ts (75 tests + the
// compile-time browser typecheck, parse.test.ts:101-110) and by the round-trip
// oracle (jsdom). Generated attribute values come from controlled
// canonical/invalid alphabets whose every member's verdict is fixture-pinned
// or follows directly from the documented grammar; the model's decoders
// restate that grammar. The `limits` field records what the control excludes.
//
// PC38 (operator decisions 2026-12-26, docs/oracles-summary.md §14): the
// alphabets carry the two REJECT domains — DQ-1 char-ref-smuggled control
// whitespace (attribute values decoding to contain \t/\n/\r) and DQ-2
// pathological magnitudes (finite parsed numbers with |v| > 1e300). Both are
// FATAL whole-file SvgParseError rejects; the model expects them at the read
// points production reads them. RED half of PC38: parse.ts still accepts.

import fc from "fast-check";
import {
  differs,
  oracleProperty,
  pass,
  type FixedHistory,
} from "@tanstack/oracles";

import type { Shape } from "./model";
import {
  parseSvgDocument,
  SvgParseError,
  type SvgDomParserConstructor,
  type SvgParseOptions,
  type SvgParseResult,
  type SvgXmlDocument,
  type SvgXmlElement,
} from "./parse";

// ---------------------------------------------------------------------------
// The generated alphabets — controlled vocabularies. Every member's verdict
// is pinned by a parse.test.ts fixture or follows directly from the documented
// grammar (the law's `limits` record what the control excludes).
// ---------------------------------------------------------------------------

/** Canonical SVG numbers — valid geometry / transform / canvas values. */
const CANON_NUMS = [
  "0", "1", "2", "3", "4", "5", "6", "7", "10", "20", "30", "40", "45", "90",
  "100", "180", "300", "360", "400", "480", "500", "640", "800", "1000", "-1",
  "-5", "-10", "-20", "-45", "-90", "-1.5", "-0.5", "0.25", "0.5", "1.5",
  "2.5", "3.5", "4.5", "12.5", "60.25", "1e2", "0.001", "10000",
  // §14 DQ-2 boundary: |v| = 1e300 exactly is FINITE and NOT over the cap
  // (the reject is strict >) — canonical accepted on every surface this
  // alphabet feeds (geometry values + transform args).
  "1e300", "-1e300",
] as const;

/** Length values with a (case-insensitive, optionally padded) px unit. */
const PX_VALUES = [
  "0px", "5px", "10PX", "2.5px", "5 px", "-5px", "480PX", "3px", "2px",
] as const;

/** Values no documented grammar accepts (geometry / length invalid). */
const INVALID_VALUES = [
  "abc", "", "12%", "5em", "1e", "junk", "NaN", "1e999", "0x10", "1 2", "--5",
  "+", "1.2.3", "50%",
] as const;

/** Paint values for fill/stroke — any non-empty string is a paint; "" is
 *  invalid (fixture parse.test.ts:430 — ignored, falls through); "none"
 *  (ci) → null. */
const PAINT_VALUES = [
  "red", "#ff0000", "none", "NONE", " none ", "blue", "green", "teal",
  "yellow", "purple", "bogus", "currentColor", "#123456", "rgba(0,0,0,0.5)",
  "",
] as const;

/** stroke-width / length declaration values (negative ignored; junk invalid). */
const LENGTH_VALUES = [
  "0", "1", "2", "2.5", "3px", "5 px", "10PX", "-2", "-5px", "2em", "abc",
  "50%", "1e2", "0.5", "1.5",
] as const;

/** fill-opacity / stroke-opacity declaration values (clamped to [0,1]). */
const OPACITY_VALUES = [
  "0", "1", "0.5", "1.5", "-0.5", "2", "abc", "50%", "2em", "3px", "1e2",
  "-2",
] as const;

/** fill-rule values — only nonzero/evenodd (case/padding-insensitive) stick. */
const FILLRULE_VALUES = [
  "nonzero", "evenodd", " nonzero ", "EVENODD", "EvenOdd", "bogus", "", "  ",
  "none",
] as const;

/** clip-path/mask values — anything but "none" (ci) is a reference → skip. */
const CLIP_VALUES = [
  "url(#c)", "url(#m)", "none", "NONE", " none ", "", "  ", "bogus",
] as const;

/** Inline-declaration properties — case/padding variants exercise the
 *  cascade's trim+lowercase (parse.ts:402). */
const DECL_PROPS = [
  "fill", "stroke", "stroke-width", "fill-opacity", "stroke-opacity",
  "fill-rule", "clip-path", "mask", "color", "display", "visibility",
  "opacity", "STROKE", "Fill", " fill", "fill-rule ",
] as const;

/** Inline-declaration values — no ":" or ";" (they would corrupt the
 *  materialized style attribute the driver builds). */
const DECL_VALUES = [
  "red", "#ff0000", "none", "NONE", " none ", "blue", "green", "teal",
  "yellow", "purple", "0", "1", "2", "2.5", "3px", "-2", "0.5", "1.5",
  "-0.5", "2em", "abc", "evenodd", "EVENODD", "nonzero", "bogus", "url(#c)",
  "url(#m)", "", "  ", "red !important", "blue !important", "blue !IMPORTANT",
  "!important", "2 !important", "rgba(0,0,0,0.5)", "currentColor", "#123456",
] as const;

/** d values — VALID_D parses (validated against path.test.ts's valid set);
 *  INVALID_D throws PathParseError. */
const VALID_D = [
  "M0 0 L10 10", "M1,1  C2.5,3   4,5  6,7  z", "", "M0 0", "M0 0 L1 1",
  "M 1 2", "m0 0 l10 10", "M0 0 H10 V10", "M0 0 Q5 5 10 0", "M0 0 L10 10 z",
  "M10 10 L20 20 L30 10 z",
] as const;
const INVALID_D = [
  "M", "M 0 0 L", "oops", "zzz", "M0 0 Q5", "M0 0 L x",
] as const;

/** points values — clean numbers only; VALID_POINTS even count ≥ 2 (a single
 *  pair is legal), INVALID_POINTS malformed under BOTH the split-based model
 *  and the lenient scanner (they agree on every member). */
const VALID_POINTS = [
  "0 0", "10 20 30 40", "1,2 3,4", "-5 -5 0 0", "1e2 0 200 100",
  "0.5 1.5 2 3", "5 5 5 5 5 5", "7 8", "  3 , 4  ", "1,2,3,4,5,6",
] as const;
const INVALID_POINTS = [
  "1 2 3", "1 2 x", "", "1e999 0", "1 2 3 4 5 6 x", "abc", "1,", "  ",
  "0 0 0", "-",
] as const;

/** viewBox values — VALID_VIEWBOXES four finite numbers; INVALID_VIEWBOXES
 *  wrong count / garbage / non-positive (per-dimension fallback). */
const VALID_VIEWBOXES = [
  "0 0 400 300", "0,0,400,300", "-10 -20 100 100", "0 0 640 480", "1 2 3 4",
  "0 0 800 600", "-5 -5 10 10", "0 0 1 1",
] as const;
const INVALID_VIEWBOXES = [
  "0 0 400", "0 0 0 0", "abc", "0 0 -1 -1", "0 0 400 300 600",
  "1e999 0 400 300", "  ", "0 0 400 0", "0 -1 -1 400",
] as const;

/** Root width/height attribute values — unitless|px ≥ 0 valid; percent /
 *  negative / garbage fall back per dimension (parse.test.ts:211-235). */
const ROOT_SIZES = [
  "800", "640", "500", "480", "480PX", "2.5px", "0", "50%", "-1", "abc",
  "10PX", "1e2",
] as const;

// ---------------------------------------------------------------------------
// PC38 §14 REJECT domains — the two rejected alphabets. Their verdicts follow
// from the recorded operator decisions (docs/oracles-summary.md §14.1 + §14.2
// interpretations 1–2), not from parse.test.ts fixtures: DQ-1 rejects any
// attribute value that DECODES to contain a literal \t, \n or \r, and DQ-2
// rejects any parsed FINITE number with |v| > 1e300 — both fatal, whole-file
// SvgParseError. The plan's strings ARE the decoded values (the stub's
// getAttribute returns them verbatim; char-ref resolution happens in the real
// DOM parser before parse.ts sees the value — literal control chars in source
// normalize to space at parse, probe-verified §14.3a, so ONLY char refs
// (&#9;/&#10;/&#13;) deliver them).
// ---------------------------------------------------------------------------

/** DQ-1 paints — the §14.2-1 surface (fill/stroke). Every position × character
 *  plus multi-char-ref combinations ("red\t\n" = &#9;&#10; adjacent). Leading/
 *  trailing control chars are trim-sensitive TODAY (the paint trims clean) —
 *  they pin that the reject scans the RAW decoded value, pre-trim. */
const SMUGGLED_PAINTS = [
  "red\t", "\tred", "re\ted",
  "red\n", "\nred", "re\ned",
  "red\r", "\rred", "re\red",
  "red\t\n", "red\r\n", "\n\tblue",
] as const;

/** DQ-1 inline-style declaration values — the whole style attribute value is
 *  the surface (a declaration's control chars taint the attribute value even
 *  when the declaration is ignored). No ":" or ";" (they would corrupt the
 *  materialized style attribute — the DECL_VALUES rule). */
const SMUGGLED_DECL_VALUES = [
  "red\t", "\tred", "re\ted",
  "blue\n", "\nblue",
  "green\r", "\rgreen",
  "red\t\n", "2\npx", "teal\r\n", "\t0\t5\t",
] as const;

/** DQ-1 declaration PROPS (rare) — a prop's control chars taint the style
 *  attribute value even when the prop is unknown/trimmed to a known one
 *  ("stroke\r" trims to "stroke" — a per-declaration post-trim scan misses
 *  it; the raw attribute-value scan does not). */
const SMUGGLED_DECL_PROPS = ["fil\tl", "fill\n", "stroke\r"] as const;

/** DQ-1 `d` — all members are VALID d today (the path tokenizer treats
 *  \t/\n/\r as separators, path.ts:89), so they import verbatim; §2.1.8 keeps
 *  d verbatim, which is exactly why a smuggled control char there breaks
 *  byte-identity on re-export (§6.1). */
const SMUGGLED_D = [
  "M0 0\tL10 10", "M0\n0 L1 1", "M0 0\rz",
  "\tM0 0", "M0 0 L10 10\n", "M1,1\tC2.5,3 4,5 6,7 z",
] as const;

/** DQ-1 points — valid-or-malformed today; the raw value carries the control
 *  chars either way. ("\t" alone tokenizes to zero numbers → skips today.) */
const SMUGGLED_POINTS = [
  "1\t2", "0 0\n10 20", "\t", "1e2\t0 200 100",
  "5 5\r5 5 5 5", "1,2\t3,4",
] as const;

/** DQ-2 magnitudes — FINITE numbers with |v| > 1e300, the grammar's
 *  provably-safe cap (§6.2: 1e300·1000 < Number.MAX_VALUE ≈ 1.8e308; the
 *  probe table shows 1e306+ overflowing fmt's ×1000 rounding to "Infinity").
 *  They parse fine today (NUMBER_RE accepts exponent form) and would flow
 *  into the document. Signed, positive and negative, up to Number.MAX_VALUE
 *  itself. Non-finite tokens ("1e999") are NOT DQ-2 cases: they stay on
 *  their recorded invalid/skip paths (they never reach fmt — §6.2). */
const HUGE_GEOM_VALUES = [
  "1e301", "1e301px", "-1e301", "9.9e307", "1.7e308", "-9.9e307px",
] as const;

/** DQ-2 stroke-width (the LENGTH_VALUES surface — a length). */
const HUGE_LENGTH_VALUES = ["1e301", "9.9e307px", "-1e305"] as const;

/** DQ-2 points — even token counts ≥ 2 (unambiguous under both scanner and
 *  count-check placements of the reject); separators varied. */
const HUGE_POINTS = [
  "1e301 0", "0 0 9.9e307 9.9e307", "-1e305 -1e305", "1e301,2e301 3,4",
] as const;

/** DQ-2 viewBox — four clean tokens each (count-unambiguous). */
const HUGE_VIEWBOXES = [
  "0 0 1e301 300", "1e301 0 400 300", "-9.9e307 0 100 100",
  "0 0 400 -1e305", "0 0 1.7976931348623157e308 300",
] as const;

/** DQ-2 root width/height (the ROOT_SIZES surface) — negative members fall
 *  back per dimension today; DQ-2 rejects them at parse, before the ≥ 0
 *  check (the cap lives in the shared length grammar). */
const HUGE_ROOT_SIZES = [
  "1e301", "9.9e307", "-1e305", "1.7976931348623157e308",
] as const;

/** The six standard transform function names (case-sensitive). */
const TF_NAMES = [
  "translate", "scale", "rotate", "skewX", "skewY", "matrix",
] as const;

/** Malformed transform attribute texts — every one fails parseTransformList
 *  (fixture-validated against parse.test.ts:584-597, plus curated members
 *  exercising each arity/name/junk rule of parse.ts:246-338). */
const MALFORMED_TRANSFORMS = [
  "abc", "translate(", "translate(1", "rotate()", "matrix(1 2 3 4 5)",
  "translate(10px 0)", "translate(1 2) junk", "ROTATE(90)",
  "translate(1e999 0)", "foo(1)", "translate(1 2 3)", "scale()", "bogus(",
  "skewX(1 2)", "matrix(1 2 3 4 5 6 7)", "translate(,)", "Scale(2)",
  "translate()", "skewX()", "rotate(1 2 3 4)",
] as const;

/** Tags v1 does not import — every one counts as a skip, children invisible
 *  (parse.ts:760-764; nested <svg>, case variants, and the unimported
 *  containers included). */
const UNSUPPORTED_TAGS = [
  "text", "image", "use", "defs", "title", "metadata", "foreignObject",
  "svg", "RECT", "Style", "marker", "linearGradient", "radialGradient",
  "pattern", "symbol", "desc", "clipPath", "filter", "mask", "style",
  "script",
] as const;

const PRIMITIVE_TAGS = [
  "rect", "circle", "ellipse", "line", "path", "polygon", "polyline",
] as const;

// ---------------------------------------------------------------------------
// The plan — a generated document tree + the injected-parser flavor.
// ---------------------------------------------------------------------------

type StyleAttrs = {
  fill: string | null;
  stroke: string | null;
  strokeWidth: string | null;
  fillOpacity: string | null;
  strokeOpacity: string | null;
  fillRule: string | null;
  clipPath: string | null;
  mask: string | null;
  styleDecls: ReadonlyArray<{ prop: string; value: string }>;
  transform: TransformPlan | null;
};

type TransformPlan =
  | {
      flavor: "list";
      fns: ReadonlyArray<{ name: string; args: ReadonlyArray<string> }>;
    }
  | { flavor: "malformed"; text: string };

type RectGeom = {
  x: string | null;
  y: string | null;
  width: string | null;
  height: string | null;
};
type CircleGeom = { cx: string | null; cy: string | null; r: string | null };
type EllipseGeom = {
  cx: string | null;
  cy: string | null;
  rx: string | null;
  ry: string | null;
};
type LineGeom = {
  x1: string | null;
  y1: string | null;
  x2: string | null;
  y2: string | null;
};
type PathGeom = { d: string | null };
type PolyGeom = { points: string | null };

type PrimitivePlan =
  | { tag: "rect"; style: StyleAttrs; geom: RectGeom }
  | { tag: "circle"; style: StyleAttrs; geom: CircleGeom }
  | { tag: "ellipse"; style: StyleAttrs; geom: EllipseGeom }
  | { tag: "line"; style: StyleAttrs; geom: LineGeom }
  | { tag: "path"; style: StyleAttrs; geom: PathGeom }
  | { tag: "polygon"; style: StyleAttrs; geom: PolyGeom }
  | { tag: "polyline"; style: StyleAttrs; geom: PolyGeom };

type GroupPlan = {
  tag: "g" | "a";
  style: StyleAttrs;
  children: ReadonlyArray<ElPlan>;
};
type UnsupportedPlan = {
  tag: string;
  style: StyleAttrs;
  children: ReadonlyArray<ElPlan>;
};
type ElPlan = PrimitivePlan | GroupPlan | UnsupportedPlan;

type RootPlan = {
  rootTag: string;
  style: StyleAttrs;
  viewBox: string | null;
  rootWidth: string | null;
  rootHeight: string | null;
  children: ReadonlyArray<ElPlan>;
};

type ImportPlan = {
  parser: "stub" | "throws" | "null-root" | "missing";
  root: RootPlan;
};

// ---------------------------------------------------------------------------
// The independent model — ORC-002: it imports NO production code. Every rule
// is restated from the recorded authorities (the parse.ts header + the JSDoc
// at each rule site, the geometry.ts formulas, the model.ts defaults); the
// fixed histories pin the corners independently via parse.test.ts fixtures,
// and the calibrations prove the check is falsifiable.
// ---------------------------------------------------------------------------

/** Matrix6 as a tuple — destructuring stays type-honest under strict mode. */
type M6 = readonly [number, number, number, number, number, number];

const MODEL_IDENTITY: M6 = [1, 0, 0, 1, 0, 0];

type ModelStyle = {
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  fillOpacity: number;
  strokeOpacity: number;
};

/** model.ts DEFAULT_STYLE — the SVG spec initial presentation values. */
const MODEL_DEFAULT_STYLE: ModelStyle = {
  fill: "#000000",
  stroke: null,
  strokeWidth: 1,
  fillOpacity: 1,
  strokeOpacity: 1,
};

// --- matrix math (geometry.ts:71-178, restated — same operation order, so
// --- the model's doubles are bit-identical to production's) ---------------

/** geometry.ts mul — applies b FIRST (the SVG transform-list convention). */
function modelMul(a: M6, b: M6): M6 {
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

function modelTranslate(tx: number, ty: number): M6 {
  return [1, 0, 0, 1, tx, ty];
}

function modelScale(sx: number, sy: number): M6 {
  return [sx, 0, 0, sy, 0, 0];
}

function modelRotateDeg(deg: number): M6 {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cos, sin, -sin, cos, 0, 0];
}

/** rotationAround = T(c)·R·T(−c) (geometry.ts:145-152). */
function modelRotationAround(cx: number, cy: number, deg: number): M6 {
  return modelMul(
    modelTranslate(cx, cy),
    modelMul(modelRotateDeg(deg), modelTranslate(-cx, -cy)),
  );
}

function modelSkewXDeg(deg: number): M6 {
  return [1, 0, Math.tan((deg * Math.PI) / 180), 1, 0, 0];
}

function modelSkewYDeg(deg: number): M6 {
  return [1, Math.tan((deg * Math.PI) / 180), 0, 1, 0, 0];
}

// --- decoders (the documented grammar, restated over the controlled
// --- alphabets; the `limits` record the tokenizer breadth they exclude) ----

/** parse.ts NUMBER_RE — the lenient tokenizer's number grammar (:169-170). */
const MODEL_NUMBER_PREFIX_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const MODEL_NUMBER_FULL_RE =
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** parseLengthValue (parse.ts:198-210): lenient number + optional "px"
 *  (case-insensitive, whitespace allowed before the unit), nothing else;
 *  undefined = invalid (garbage, "%", trailing junk, non-finite). */
function modelParseLength(raw: string): number | undefined {
  const s = raw.trim();
  const match = MODEL_NUMBER_PREFIX_RE.exec(s);
  if (match === null) return undefined;
  const text = match[0];
  if (text === undefined) return undefined; // unreachable — a match carries [0]
  const value = Number(text);
  if (!Number.isFinite(value)) return undefined;
  const rest = s.slice(text.length).trim();
  if (rest !== "" && rest.toLowerCase() !== "px") return undefined;
  return value;
}

/** readNumberAttr (parse.ts:212-225): absent → the SVG initial value;
 *  present but invalid → undefined = element error (the caller skips). */
function modelReadNumberAttr(
  raw: string | null,
  fallback: number,
): number | undefined {
  if (raw === null) return fallback;
  return modelParseLength(raw);
}

/** parsePointsValue (parse.ts:344-371) over the documented grammar: comma/
 *  whitespace separation, every token a finite number, ≥ 2 and even count;
 *  a single pair is legal (degenerate per spec). null = malformed → skip. */
function modelDecodePoints(
  raw: string,
): ReadonlyArray<readonly [number, number]> | null {
  const nums: number[] = [];
  for (const token of raw.split(/[,\s]+/)) {
    if (token === "") continue;
    const n = Number(token);
    if (!Number.isFinite(n)) return null;
    nums.push(n);
  }
  if (nums.length < 2 || nums.length % 2 === 1) return null;
  const pairs: [number, number][] = [];
  for (let k = 0; k + 1 < nums.length; k += 2) {
    const x = nums[k];
    const y = nums[k + 1];
    if (x === undefined || y === undefined) return null; // unreachable — type-honest
    pairs.push([x, y]);
  }
  return pairs;
}

/** parseNumberList (parse.ts:504-520): exactly `expected` finite
 *  comma-wsp-separated numbers, or null. */
function modelDecodeNumberList(
  raw: string,
  expected: number,
): readonly number[] | null {
  const nums: number[] = [];
  for (const token of raw.split(/[,\s]+/)) {
    if (token === "") continue;
    const n = Number(token);
    if (!Number.isFinite(n)) return null;
    nums.push(n);
  }
  return nums.length === expected ? nums : null;
}

/** parseSizeAttribute (parse.ts:497-502): unitless|px, finite, ≥ 0. */
function modelParseSize(raw: string | null): number | undefined {
  if (raw === null) return undefined;
  const n = modelParseLength(raw);
  if (n === undefined || n < 0) return undefined;
  return n;
}

/** resolveCanvas (parse.ts:522-548): viewBox w/h when present and positive
 *  (min-x/min-y deliberately NOT applied — no translate-on-import); else the
 *  width/height attributes per dimension; else the 800×600 default. */
function modelResolveCanvas(root: RootPlan): {
  width: number;
  height: number;
} {
  if (root.viewBox !== null) {
    const nums = modelDecodeNumberList(root.viewBox, 4);
    if (nums !== null) {
      const vw = nums[2];
      const vh = nums[3];
      if (vw !== undefined && vh !== undefined && vw > 0 && vh > 0) {
        return { width: vw, height: vh };
      }
    }
  }
  return {
    width: modelParseSize(root.rootWidth) ?? 800,
    height: modelParseSize(root.rootHeight) ?? 600,
  };
}

// --- the §14 REJECT domains (PC38) — DQ-1 control whitespace + DQ-2
// --- pathological magnitudes, both fatal whole-file SvgParseError. The
// --- checks sit at the same read points production reads them (the oracle's
// --- law is about the FIXED parser, recorded in §14.1 — the model restates
// --- the decision, not the unfixed code): readElementStyle reads the style
// --- values + parses stroke-width for EVERY walked element BEFORE the
// --- caller's clip/mask and transform skip decisions (parse.ts:709-725);
// --- buildShape reads d/points/geometry (parse.ts:571-684); resolveCanvas
// --- reads the root viewBox/width/height (parse.ts:830-833 — only when
// --- shapes > 0, and with zero shapes the document rejects anyway, so the
// --- outcome is the same either way). The root's OWN transform is never
// --- read (parse.ts:811-813) and children of skipped subtrees are never
// --- walked — taint there is invisible, not rejected.

/** DQ-1: the three control characters a char ref can smuggle past XML
 *  attribute-value normalization (§14.3a — literal ones normalize to space). */
const CTRL_WS_RE = /[\t\n\r]/;

/** DQ-2 cap: the grammar's provably-safe 1e300 (§6.2/§14.1). The check is
 *  STRICT (> not ≥) and gates on FINITENESS — non-finite tokens ("1e999")
 *  stay on their recorded invalid/skip paths. */
const MODEL_MAGNITUDE_CAP = 1e300;

function modelCarriesCtrlWs(value: string): boolean {
  return CTRL_WS_RE.test(value);
}

/** DQ-1 on the style values readElementStyle reads that the model can HOLD:
 *  the fill/stroke paint attributes + the whole style attribute (every
 *  declaration's prop AND value materializes into it — a per-declaration
 *  post-trim scan would miss prop taint and trimmable leading/trailing
 *  control chars; the raw attribute value carries them all). The other five
 *  presentation attributes (stroke-width/opacities/fill-rule/clip-path/mask)
 *  are outside the §14.2-1 reject surface — and tokenize \t/\n/\r as ordinary
 *  whitespace, so no control chars are generated there. */
function modelStyleCarriesCtrlWs(style: StyleAttrs): boolean {
  if (style.fill !== null && modelCarriesCtrlWs(style.fill)) return true;
  if (style.stroke !== null && modelCarriesCtrlWs(style.stroke)) return true;
  return style.styleDecls.some(
    ({ prop, value }) => modelCarriesCtrlWs(prop) || modelCarriesCtrlWs(value),
  );
}

/** DQ-2 on one raw value through the shared parseLengthValue grammar
 *  (readNumberAttr geometry, stroke-width, root sizes): the reject fires on
 *  a FINITE parsed number over the cap — before any unit/sign/extent/
 *  validity check downstream (the cap lives in the length grammar itself). */
function modelLengthCarriesHugeNumber(raw: string): boolean {
  const n = modelParseLength(raw);
  return n !== undefined && Math.abs(n) > MODEL_MAGNITUDE_CAP;
}

/** DQ-2 on one stroke-width declaration value (a length). */
function modelStyleCarriesHugeLength(style: StyleAttrs): boolean {
  return (
    style.strokeWidth !== null && modelLengthCarriesHugeNumber(style.strokeWidth)
  );
}

/** DQ-2 on a token-scanned surface (points, viewBox): any FINITE token over
 *  the cap — the reject fires inside the scanner, before the count/
 *  validity checks. Generated members are clean whole tokens, so the
 *  scanner-vs-Number distinction is unambiguous. */
function modelTokensCarryHugeNumber(raw: string): boolean {
  for (const token of raw.split(/[,\s]+/)) {
    if (token === "") continue;
    const n = Number(token);
    if (Number.isFinite(n) && Math.abs(n) > MODEL_MAGNITUDE_CAP) return true;
  }
  return false;
}

/** DQ-1 on d/points — the surfaces buildShape reads that the model holds as
 *  strings (d VERBATIM per §2.1.8; points raw-tolerant). Checked only where
 *  buildShape reads them: supported primitives that reach it (NOT clip- or
 *  transform-skipped, NOT inside a skipped subtree). */
function modelPrimitiveCarriesSmuggledCtrlWs(el: PrimitivePlan): boolean {
  if (el.tag === "path") {
    return el.geom.d !== null && modelCarriesCtrlWs(el.geom.d);
  }
  if (el.tag === "polygon" || el.tag === "polyline") {
    return el.geom.points !== null && modelCarriesCtrlWs(el.geom.points);
  }
  return false;
}

/** DQ-2 on the geometry surface buildShape reads (coordinates, extents,
 *  radii — all through readNumberAttr) + points tokens. `d` is EXCLUDED
 *  (§14.2-2: verbatim, never flows through fmt — no magnitude path). */
function modelPrimitiveCarriesHugeNumber(el: PrimitivePlan): boolean {
  switch (el.tag) {
    case "rect":
      return [el.geom.x, el.geom.y, el.geom.width, el.geom.height].some(
        (raw) => raw !== null && modelLengthCarriesHugeNumber(raw),
      );
    case "circle":
      return [el.geom.cx, el.geom.cy, el.geom.r].some(
        (raw) => raw !== null && modelLengthCarriesHugeNumber(raw),
      );
    case "ellipse":
      return [el.geom.cx, el.geom.cy, el.geom.rx, el.geom.ry].some(
        (raw) => raw !== null && modelLengthCarriesHugeNumber(raw),
      );
    case "line":
      return [el.geom.x1, el.geom.y1, el.geom.x2, el.geom.y2].some(
        (raw) => raw !== null && modelLengthCarriesHugeNumber(raw),
      );
    case "polygon":
    case "polyline":
      return (
        el.geom.points !== null && modelTokensCarryHugeNumber(el.geom.points)
      );
    case "path":
      return false; // d stays verbatim (§14.2-2) — never magnitude-checked
  }
}

/** DQ-2 on the root canvas attributes (viewBox tokens + width/height
 *  lengths) — resolveCanvas reads them; with zero shapes the document
 *  rejects anyway, so checking unconditionally is outcome-equivalent. */
function modelRootCanvasCarriesHugeNumber(root: RootPlan): boolean {
  if (root.viewBox !== null && modelTokensCarryHugeNumber(root.viewBox)) {
    return true;
  }
  if (root.rootWidth !== null && modelLengthCarriesHugeNumber(root.rootWidth)) {
    return true;
  }
  return (
    root.rootHeight !== null && modelLengthCarriesHugeNumber(root.rootHeight)
  );
}

// --- style import (§2.1.6 cascade + §4.2 attributes + inline declarations) --

type ModelFillRule = "nonzero" | "evenodd";

type ModelPatch = {
  fill?: string | null;
  stroke?: string | null;
  strokeWidth?: number;
  fillOpacity?: number;
  strokeOpacity?: number;
};

type ModelStyleRead = {
  patch: ModelPatch;
  fillRule: ModelFillRule | undefined;
  hasClipOrMaskRef: boolean;
};

/** parseInlineStyle (parse.ts:391-413): prop trim+lowercase, value trim,
 *  "!important" stripped (case-insensitive), empty prop/value skipped. */
function modelParseInlineDecls(
  style: StyleAttrs,
): { prop: string; value: string }[] {
  const decls: { prop: string; value: string }[] = [];
  for (const { prop, value } of style.styleDecls) {
    const p = prop.trim().toLowerCase();
    let v = value.trim();
    if (v.toLowerCase().endsWith("!important")) {
      v = v.slice(0, -"!important".length).trim();
    }
    if (p === "" || v === "") continue;
    decls.push({ prop: p, value: v });
  }
  return decls;
}

/** readElementStyle (parse.ts:415-480): presentation attributes in cascade
 *  order first, then the inline declarations (the style attribute outranks
 *  presentation attributes; later declarations win). */
function modelReadStyle(style: StyleAttrs): ModelStyleRead {
  const sources: { prop: string; value: string }[] = [];
  if (style.fill !== null) sources.push({ prop: "fill", value: style.fill });
  if (style.stroke !== null) sources.push({ prop: "stroke", value: style.stroke });
  if (style.strokeWidth !== null) {
    sources.push({ prop: "stroke-width", value: style.strokeWidth });
  }
  if (style.fillOpacity !== null) {
    sources.push({ prop: "fill-opacity", value: style.fillOpacity });
  }
  if (style.strokeOpacity !== null) {
    sources.push({ prop: "stroke-opacity", value: style.strokeOpacity });
  }
  if (style.fillRule !== null) {
    sources.push({ prop: "fill-rule", value: style.fillRule });
  }
  if (style.clipPath !== null) {
    sources.push({ prop: "clip-path", value: style.clipPath });
  }
  if (style.mask !== null) sources.push({ prop: "mask", value: style.mask });
  sources.push(...modelParseInlineDecls(style));

  const patch: ModelPatch = {};
  let fillRule: ModelFillRule | undefined;
  let hasClipOrMaskRef = false;

  for (const { prop, value } of sources) {
    switch (prop) {
      case "fill":
      case "stroke": {
        const v = value.trim();
        if (v === "") break; // invalid declaration — ignored, falls through
        const paint = v.toLowerCase() === "none" ? null : v;
        if (prop === "fill") patch.fill = paint;
        else patch.stroke = paint;
        break;
      }
      case "stroke-width": {
        const n = modelParseLength(value);
        // negative stroke-width: spec error → declaration ignored
        if (n !== undefined && n >= 0) patch.strokeWidth = n;
        break;
      }
      case "fill-opacity":
      case "stroke-opacity": {
        const n = modelParseLength(value);
        if (n === undefined) break;
        const clamped = Math.min(1, Math.max(0, n)); // the spec clamps
        if (prop === "fill-opacity") patch.fillOpacity = clamped;
        else patch.strokeOpacity = clamped;
        break;
      }
      case "fill-rule": {
        const v = value.trim().toLowerCase();
        if (v === "nonzero" || v === "evenodd") fillRule = v;
        break;
      }
      case "clip-path":
      case "mask": {
        if (value.trim().toLowerCase() !== "none") hasClipOrMaskRef = true;
        break;
      }
      default:
        break; // unknown properties — outside the import subset, ignored
    }
  }
  return { patch, fillRule, hasClipOrMaskRef };
}

/** applyStylePatch (parse.ts:482-491): paint uses !== undefined (null is a
 *  valid paint), numbers use ?? (undefined = not declared). */
function modelApplyPatch(base: ModelStyle, patch: ModelPatch): ModelStyle {
  return {
    fill: patch.fill !== undefined ? patch.fill : base.fill,
    stroke: patch.stroke !== undefined ? patch.stroke : base.stroke,
    strokeWidth: patch.strokeWidth ?? base.strokeWidth,
    fillOpacity: patch.fillOpacity ?? base.fillOpacity,
    strokeOpacity: patch.strokeOpacity ?? base.strokeOpacity,
  };
}

// --- transform lists (parse.ts:231-338 — every standard syntax, composed
// --- left-to-right: for "A B", mul(acc, B) applies B FIRST) -----------------

/** buildTransformFunction (parse.ts:283-338): arity rules + the geometry.ts
 *  formulas; null = unknown name (case-sensitive) / wrong arity / malformed
 *  argument. Generated args are whole canonical numbers, so the full-number
 *  test below is exactly production's per-argument scan. */
function modelBuildTransformFunction(
  name: string,
  rawArgs: readonly string[],
): M6 | null {
  const args: number[] = [];
  for (const raw of rawArgs) {
    if (!MODEL_NUMBER_FULL_RE.test(raw)) return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    args.push(n);
  }
  switch (name) {
    case "translate": {
      if (args.length < 1 || args.length > 2) return null;
      const [tx, ty] = args;
      if (tx === undefined) return null;
      return modelTranslate(tx, ty ?? 0);
    }
    case "scale": {
      if (args.length < 1 || args.length > 2) return null;
      const [sx, sy] = args;
      if (sx === undefined) return null;
      return modelScale(sx, sy ?? sx);
    }
    case "rotate": {
      if (args.length < 1 || args.length > 3) return null;
      const [deg, cx, cy] = args;
      if (deg === undefined) return null;
      if (cx === undefined) return modelRotateDeg(deg);
      return modelRotationAround(cx, cy ?? 0, deg);
    }
    case "skewX": {
      if (args.length !== 1) return null;
      const [deg] = args;
      if (deg === undefined) return null;
      return modelSkewXDeg(deg);
    }
    case "skewY": {
      if (args.length !== 1) return null;
      const [deg] = args;
      if (deg === undefined) return null;
      return modelSkewYDeg(deg);
    }
    case "matrix": {
      if (args.length !== 6) return null;
      const [a, b, c, d, e, f] = args;
      if (
        a === undefined ||
        b === undefined ||
        c === undefined ||
        d === undefined ||
        e === undefined ||
        f === undefined
      ) {
        return null;
      }
      return [a, b, c, d, e, f];
    }
    default:
      return null; // unknown function name (case-sensitive per the SVG spec)
  }
}

/** parseTransformList (parse.ts:246-281): the left-to-right fold; null on
 *  ANY malformed function; an empty list is valid and yields the identity. */
function modelTransformMatrix(plan: TransformPlan): M6 | null {
  if (plan.flavor === "malformed") return null;
  let acc: M6 = MODEL_IDENTITY;
  for (const { name, args } of plan.fns) {
    const fn = modelBuildTransformFunction(name, args);
    if (fn === null) return null;
    acc = modelMul(acc, fn);
  }
  return acc;
}

// --- the normalized observation — the shape BOTH sides produce, so the
// --- check compares like with like (ids dense, transforms -0-normalized,
// --- skip kinds sorted) ----------------------------------------------------

type NormStyle = ModelStyle;

type NormSkipped = {
  count: number;
  kinds: ReadonlyArray<readonly [string, number]>;
};

type NormShape =
  | { kind: "rect"; id: string; x: number; y: number; width: number; height: number; style: NormStyle; transform: readonly number[] }
  | { kind: "ellipse"; id: string; cx: number; cy: number; rx: number; ry: number; style: NormStyle; transform: readonly number[] }
  | { kind: "line"; id: string; x1: number; y1: number; x2: number; y2: number; style: NormStyle; transform: readonly number[] }
  | { kind: "path"; id: string; d: string; fillRule: ModelFillRule; style: NormStyle; transform: readonly number[] }
  | { kind: "polygon"; id: string; points: ReadonlyArray<readonly [number, number]>; style: NormStyle; transform: readonly number[] }
  | { kind: "polyline"; id: string; points: ReadonlyArray<readonly [number, number]>; style: NormStyle; transform: readonly number[] };

/** The single observation the driver records at the one checkpoint. */
type ModelResult =
  | { outcome: "error"; errorName: "SvgParseError" }
  | {
      outcome: "ok";
      canvas: { width: number; height: number };
      shapes: NormShape[];
      skipped: NormSkipped;
    };

/** -0 normalization (the round-trip oracle's precedent — affine components
 *  can carry -0; the comparison must not see it). */
function zeroFix(v: number): number {
  return v === 0 ? 0 : v;
}

function normalizeTransform(m: readonly number[]): readonly number[] {
  return m.map(zeroFix);
}

function normalizeSkipped(skipped: Record<string, number>): NormSkipped {
  let count = 0;
  const kinds = Object.keys(skipped)
    .sort()
    .map((tag) => {
      const n = skipped[tag] ?? 0;
      count += n;
      return [tag, n] as const;
    });
  return { count, kinds };
}

function isGroupPlan(el: ElPlan): el is GroupPlan {
  return el.tag === "g" || el.tag === "a";
}

function isPrimitivePlan(el: ElPlan): el is PrimitivePlan {
  return (PRIMITIVE_TAGS as readonly string[]).includes(el.tag);
}

/** buildShape (parse.ts:564-684): the six v1 kinds; null = element error
 *  (skip). `nextId` is called exactly once per SUCCESSFUL shape — ids stay
 *  dense, skipped elements burn nothing (parse.ts:569). */
function modelBuildShape(
  el: PrimitivePlan,
  transform: M6,
  style: ModelStyle,
  fillRule: ModelFillRule,
  nextId: () => string,
): NormShape | null {
  const normStyle: NormStyle = { ...style };
  const normTransform = normalizeTransform(transform);
  switch (el.tag) {
    case "rect": {
      const x = modelReadNumberAttr(el.geom.x, 0);
      const y = modelReadNumberAttr(el.geom.y, 0);
      const width = modelReadNumberAttr(el.geom.width, 0);
      const height = modelReadNumberAttr(el.geom.height, 0);
      if (
        x === undefined ||
        y === undefined ||
        width === undefined ||
        height === undefined ||
        width < 0 ||
        height < 0
      ) {
        return null; // spec: negative extent → the element shall not render
      }
      return {
        kind: "rect",
        id: nextId(),
        x,
        y,
        width,
        height,
        style: normStyle,
        transform: normTransform,
      };
    }
    case "circle": {
      const cx = modelReadNumberAttr(el.geom.cx, 0);
      const cy = modelReadNumberAttr(el.geom.cy, 0);
      const r = modelReadNumberAttr(el.geom.r, 0);
      if (cx === undefined || cy === undefined || r === undefined || r < 0) {
        return null;
      }
      // circle → ellipse normalization (§4.2): rx = ry = r.
      return {
        kind: "ellipse",
        id: nextId(),
        cx,
        cy,
        rx: r,
        ry: r,
        style: normStyle,
        transform: normTransform,
      };
    }
    case "ellipse": {
      const cx = modelReadNumberAttr(el.geom.cx, 0);
      const cy = modelReadNumberAttr(el.geom.cy, 0);
      const rx = modelReadNumberAttr(el.geom.rx, 0);
      const ry = modelReadNumberAttr(el.geom.ry, 0);
      if (
        cx === undefined ||
        cy === undefined ||
        rx === undefined ||
        ry === undefined ||
        rx < 0 ||
        ry < 0
      ) {
        return null;
      }
      return {
        kind: "ellipse",
        id: nextId(),
        cx,
        cy,
        rx,
        ry,
        style: normStyle,
        transform: normTransform,
      };
    }
    case "line": {
      const x1 = modelReadNumberAttr(el.geom.x1, 0);
      const y1 = modelReadNumberAttr(el.geom.y1, 0);
      const x2 = modelReadNumberAttr(el.geom.x2, 0);
      const y2 = modelReadNumberAttr(el.geom.y2, 0);
      if (
        x1 === undefined ||
        y1 === undefined ||
        x2 === undefined ||
        y2 === undefined
      ) {
        return null;
      }
      return {
        kind: "line",
        id: nextId(),
        x1,
        y1,
        x2,
        y2,
        style: normStyle,
        transform: normTransform,
      };
    }
    case "path": {
      const d = el.geom.d;
      if (d === null) return null; // required — absent → shall not render
      // VALID_D membership stands in for parsePath's verdict over the
      // generated alphabet (the set is fixture-validated; d is stored
      // VERBATIM regardless — §2.1.8).
      if (!(VALID_D as readonly string[]).includes(d)) return null;
      return {
        kind: "path",
        id: nextId(),
        d,
        fillRule,
        style: normStyle,
        transform: normTransform,
      };
    }
    case "polygon":
    case "polyline": {
      const raw = el.geom.points;
      if (raw === null) return null;
      const points = modelDecodePoints(raw);
      if (points === null) return null;
      return el.tag === "polygon"
        ? {
            kind: "polygon",
            id: nextId(),
            points,
            style: normStyle,
            transform: normTransform,
          }
        : {
            kind: "polyline",
            id: nextId(),
            points,
            style: normStyle,
            transform: normTransform,
          };
    }
  }
  return null; // unreachable — walkChildren dispatches only supported tags
}

type ModelWalkCtx = {
  shapes: NormShape[];
  nextId: () => string;
  skipped: Record<string, number>;
  /** §14 DQ-1/DQ-2: a fatal whole-file reject was found — the walk aborts. */
  fatal: boolean;
};

function modelRecordSkip(ctx: ModelWalkCtx, tag: string): void {
  ctx.skipped[tag] = (ctx.skipped[tag] ?? 0) + 1;
}

/** walkChildren (parse.ts:686-767): flatten one level. Clip/mask references
 *  skip (children invisible); a malformed transform skips the element — for
 *  a group, its WHOLE subtree, counted once; groups compose their transform
 *  and inherit style + fill-rule; unsupported tags count once, children
 *  invisible. Composition order: world = mul(cumAncestor, own) — the
 *  child's own transform touches its coordinates FIRST. */
function modelWalkChildren(
  children: ReadonlyArray<ElPlan>,
  cumTransform: M6,
  cumStyle: ModelStyle,
  cumFillRule: ModelFillRule,
  ctx: ModelWalkCtx,
): void {
  for (const el of children) {
    const tag = el.tag;
    // §14 DQ-1/DQ-2: readElementStyle reads the style values + parses
    // stroke-width for EVERY walked element (any tag) BEFORE the caller's
    // clip/mask and transform skip decisions (parse.ts:709, :712-725) — a
    // reject here kills the whole file, skipped or not.
    if (modelStyleCarriesCtrlWs(el.style) || modelStyleCarriesHugeLength(el.style)) {
      ctx.fatal = true;
      return;
    }
    const styleRead = modelReadStyle(el.style);
    if (styleRead.hasClipOrMaskRef) {
      modelRecordSkip(ctx, tag);
      continue;
    }
    const ownTransform =
      el.style.transform === null
        ? MODEL_IDENTITY
        : modelTransformMatrix(el.style.transform);
    if (ownTransform === null) {
      modelRecordSkip(ctx, tag);
      continue;
    }
    const worldTransform = modelMul(cumTransform, ownTransform);
    const style = modelApplyPatch(cumStyle, styleRead.patch);
    const fillRule = styleRead.fillRule ?? cumFillRule;
    if (isGroupPlan(el)) {
      modelWalkChildren(el.children, worldTransform, style, fillRule, ctx);
      continue;
    }
    if (isPrimitivePlan(el)) {
      // §14 DQ-1/DQ-2: buildShape reads d/points/geometry (parse.ts:571-684)
      // — only here, and only for elements that reached it (NOT clip- or
      // transform-skipped, NOT inside a skipped subtree).
      if (
        modelPrimitiveCarriesSmuggledCtrlWs(el) ||
        modelPrimitiveCarriesHugeNumber(el)
      ) {
        ctx.fatal = true;
        return;
      }
      const shape = modelBuildShape(
        el,
        worldTransform,
        style,
        fillRule,
        ctx.nextId,
      );
      if (shape === null) modelRecordSkip(ctx, tag);
      else ctx.shapes.push(shape);
      continue;
    }
    modelRecordSkip(ctx, tag);
  }
}

/** modelSimulate — the whole import law: parser flavor → root tag → walk →
 *  zero-shape rejection → canvas. The root's own transform/clip/mask are
 *  IGNORED (parse.ts:811-813, recorded); its paint seeds inheritance. The §14
 *  reject domains are checked at the same read points production reads them:
 *  the root's style values + stroke-width (readElementStyle, parse.ts:814),
 *  each walked element's style values + stroke-width, each primitive's
 *  d/points/geometry (buildShape), and the root canvas attributes
 *  (resolveCanvas — outcome-equivalent to the zero-shape check: with zero
 *  shapes the document rejects anyway). */
function modelSimulate(plan: ImportPlan): ModelResult {
  if (plan.parser !== "stub") {
    return { outcome: "error", errorName: "SvgParseError" };
  }
  if (plan.root.rootTag !== "svg") {
    return { outcome: "error", errorName: "SvgParseError" };
  }
  // §14 DQ-1/DQ-2: the root's style values are read (and stroke-width
  // parsed) before the walk — the root's own transform is NEVER read
  // (parse.ts:811-813), so it carries no reject surface.
  if (
    modelStyleCarriesCtrlWs(plan.root.style) ||
    modelStyleCarriesHugeLength(plan.root.style)
  ) {
    return { outcome: "error", errorName: "SvgParseError" };
  }
  // createShapeIdFactory (model.ts:157-163): "s1", "s2", … per import.
  let next = 0;
  const nextId = (): string => {
    next += 1;
    return `s${next}`;
  };
  const ctx: ModelWalkCtx = { shapes: [], nextId, skipped: {}, fatal: false };
  const rootStyleRead = modelReadStyle(plan.root.style);
  modelWalkChildren(
    plan.root.children,
    MODEL_IDENTITY,
    modelApplyPatch(MODEL_DEFAULT_STYLE, rootStyleRead.patch),
    rootStyleRead.fillRule ?? "nonzero",
    ctx,
  );
  if (ctx.fatal) {
    return { outcome: "error", errorName: "SvgParseError" };
  }
  if (ctx.shapes.length === 0) {
    return { outcome: "error", errorName: "SvgParseError" };
  }
  // §14 DQ-2: resolveCanvas reads viewBox/width/height only when shapes > 0;
  // with zero shapes the document rejects anyway — same outcome either way.
  if (modelRootCanvasCarriesHugeNumber(plan.root)) {
    return { outcome: "error", errorName: "SvgParseError" };
  }
  return {
    outcome: "ok",
    canvas: modelResolveCanvas(plan.root),
    shapes: ctx.shapes,
    skipped: normalizeSkipped(ctx.skipped),
  };
}

// ---------------------------------------------------------------------------
// Fixed histories — each cites the parse.test.ts fixture that pins it. The
// fixtures STAY; these replay the same corners through the generated domain.
// ---------------------------------------------------------------------------

function styleAttrs(over: Partial<StyleAttrs> = {}): StyleAttrs {
  return {
    fill: null,
    stroke: null,
    strokeWidth: null,
    fillOpacity: null,
    strokeOpacity: null,
    fillRule: null,
    clipPath: null,
    mask: null,
    styleDecls: [],
    transform: null,
    ...over,
  };
}

function decl(prop: string, value: string): { prop: string; value: string } {
  return { prop, value };
}

function fn(name: string, ...args: string[]): {
  name: string;
  args: string[];
} {
  return { name, args };
}

function tfList(
  ...fns: ReadonlyArray<{ name: string; args: string[] }>
): TransformPlan {
  return { flavor: "list", fns };
}

function tfBad(text: string): TransformPlan {
  return { flavor: "malformed", text };
}

function rectPrim(
  x: string | null,
  y: string | null,
  width: string | null,
  height: string | null,
  style: StyleAttrs = styleAttrs(),
): PrimitivePlan {
  return { tag: "rect", style, geom: { x, y, width, height } };
}

function circlePrim(
  cx: string | null,
  cy: string | null,
  r: string | null,
  style: StyleAttrs = styleAttrs(),
): PrimitivePlan {
  return { tag: "circle", style, geom: { cx, cy, r } };
}

function ellipsePrim(
  cx: string | null,
  cy: string | null,
  rx: string | null,
  ry: string | null,
  style: StyleAttrs = styleAttrs(),
): PrimitivePlan {
  return { tag: "ellipse", style, geom: { cx, cy, rx, ry } };
}

function linePrim(
  x1: string | null,
  y1: string | null,
  x2: string | null,
  y2: string | null,
  style: StyleAttrs = styleAttrs(),
): PrimitivePlan {
  return { tag: "line", style, geom: { x1, y1, x2, y2 } };
}

function pathPrim(
  d: string | null,
  style: StyleAttrs = styleAttrs(),
): PrimitivePlan {
  return { tag: "path", style, geom: { d } };
}

function polyPrim(
  tag: "polygon" | "polyline",
  points: string | null,
  style: StyleAttrs = styleAttrs(),
): PrimitivePlan {
  return { tag, style, geom: { points } };
}

function groupEl(
  tag: "g" | "a",
  children: ReadonlyArray<ElPlan>,
  style: StyleAttrs = styleAttrs(),
): GroupPlan {
  return { tag, style, children };
}

function unsupportedEl(
  tag: string,
  children: ReadonlyArray<ElPlan> = [],
  style: StyleAttrs = styleAttrs(),
): UnsupportedPlan {
  return { tag, style, children };
}

function rootPlan(
  children: ReadonlyArray<ElPlan>,
  over: Partial<RootPlan> = {},
): RootPlan {
  return {
    rootTag: "svg",
    style: styleAttrs(),
    viewBox: null,
    rootWidth: null,
    rootHeight: null,
    children,
    ...over,
  };
}

function makePlan(
  children: ReadonlyArray<ElPlan>,
  over: Partial<RootPlan> = {},
  parser: ImportPlan["parser"] = "stub",
): ImportPlan {
  return { parser, root: rootPlan(children, over) };
}

const fixed: FixedHistory<ImportPlan>[] = [
  {
    // parse.test.ts:239-243 (rect attributes read) + :381-394 (all five
    // presentation properties)
    name: "baseline: one rect, all five presentation attributes",
    history: makePlan([
      rectPrim(
        "10",
        "12.5",
        "60.25",
        "30",
        styleAttrs({
          fill: "red",
          stroke: "blue",
          strokeWidth: "2",
          fillOpacity: "0.5",
          strokeOpacity: "1",
        }),
      ),
    ]),
  },
  {
    // parse.test.ts:239-243 — absent attributes take the spec initial 0
    name: "absent geometry attributes take the SVG initial value 0",
    history: makePlan([rectPrim(null, null, null, null)]),
  },
  {
    // parse.test.ts:246-260 (negative extent skips, negative coordinates
    // legal) + :267-274 (negative r skips)
    name: "negative extents and radii skip; negative coordinates import",
    history: makePlan([
      rectPrim("10", "10", "-5", "10"),
      rectPrim("1", "1", "5", "5"),
      circlePrim("5", "5", "-5"),
      linePrim("-5", "-5", "0", "0"),
    ]),
  },
  {
    // parse.test.ts:246-252 (garbage geometry skips) + :302-307 (malformed
    // d skips) + :360-366 (ids dense — skipped elements burn nothing)
    name: "garbage geometry and malformed d skip — ids stay dense",
    history: makePlan([
      rectPrim("abc", "0", "5", "5"),
      pathPrim("M 0 0 L"),
      rectPrim("0", "0", "5", "5"),
      pathPrim("M0 0"),
    ]),
  },
  {
    // parse.test.ts:290-301 (d stored VERBATIM; d="" is legal)
    name: "path d stored VERBATIM; empty d legal",
    history: makePlan([
      pathPrim("M0 0 L10 10"),
      pathPrim(""),
      pathPrim("m0 0 l10 10"),
    ]),
  },
  {
    // parse.test.ts:324-353 (points tolerant of separation; odd/garbage
    // skip)
    name: "points: tolerant separation; single pair legal; odd/garbage skip",
    history: makePlan([
      polyPrim("polygon", "1,2 3,4"),
      polyPrim("polyline", "7 8"),
      polyPrim("polygon", "1 2 3"),
      polyPrim("polygon", "abc"),
    ]),
  },
  {
    // parse.test.ts:309-322 (fill-rule attribute/inline/invalid) +
    // :473-487 (fill-rule inherits from groups, overrides per path)
    name: "fill-rule: attribute, inline, inheritance, invalid falls through",
    history: makePlan([
      pathPrim("M0 0", styleAttrs({ fillRule: "evenodd" })),
      groupEl("g", [pathPrim("M0 0")], styleAttrs({ fillRule: "evenodd" })),
      pathPrim(
        "M0 0",
        styleAttrs({ styleDecls: [decl("fill-rule", "bogus")] }),
      ),
    ]),
  },
  {
    // parse.test.ts:415-426 (the style attribute outranks presentation
    // attributes; later declarations win; !important stripped)
    name: "style attribute outranks presentation attributes; later decls win; !important stripped",
    history: makePlan([
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({ fill: "red", styleDecls: [decl("fill", "blue")] }),
      ),
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({
          styleDecls: [decl("fill", "green"), decl("fill", "teal")],
        }),
      ),
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({ fill: "red", styleDecls: [decl("fill", "blue !important")] }),
      ),
    ]),
  },
  {
    // parse.test.ts:427-442 (invalid declarations fall through — CSS
    // semantics; opacity clamps to [0,1])
    name: "invalid declarations fall through; opacity clamps to [0,1]",
    history: makePlan([
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({
          fill: "",
          strokeWidth: "-2",
          fillOpacity: "2",
          strokeOpacity: "-0.5",
        }),
      ),
    ]),
  },
  {
    // parse.test.ts:449-472 (group paint inherits; own declarations win;
    // the root <svg>'s own paint seeds inheritance)
    name: "group paint inherits; own declarations win; root <svg> seeds",
    history: makePlan(
      [
        rectPrim("0", "0", "5", "5"),
        groupEl(
          "g",
          [rectPrim("0", "0", "5", "5")],
          styleAttrs({ fill: "green" }),
        ),
        groupEl(
          "g",
          [rectPrim("0", "0", "5", "5")],
          styleAttrs({ fill: "green", styleDecls: [decl("fill", "yellow")] }),
        ),
      ],
      { style: styleAttrs({ fill: "purple" }) },
    ),
  },
  {
    // parse.test.ts:696-710 (clip-path/mask references skip; 'none'
    // imports; inline declarations count)
    name: "clip-path/mask references skip; 'none' imports; inline declarations count",
    history: makePlan([
      rectPrim("0", "0", "5", "5", styleAttrs({ clipPath: "url(#c)" })),
      rectPrim("0", "0", "5", "5", styleAttrs({ mask: "url(#m)" })),
      rectPrim("0", "0", "5", "5", styleAttrs({ clipPath: "none" })),
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({
          clipPath: "none",
          styleDecls: [decl("clip-path", "url(#c)")],
        }),
      ),
    ]),
  },
  {
    // parse.test.ts:673-695 (unimported elements counted by tag) — defs>rect
    // and svg>rect children are INVISIBLE (the fixture's exact shape; the
    // generator gives unsupported elements primitive children only — the
    // strongest recursion detector); 7 kinds, count 7
    name: "unimported tags count once — defs children invisible",
    history: makePlan([
      unsupportedEl("text"),
      unsupportedEl("image"),
      unsupportedEl("use"),
      unsupportedEl("defs", [rectPrim("0", "0", "5", "5")]),
      unsupportedEl("foreignObject"),
      unsupportedEl("title"),
      unsupportedEl("svg", [rectPrim("0", "0", "1", "1")]),
      rectPrim("0", "0", "5", "5"),
    ]),
  },
  {
    // parse.test.ts:711-715 (tag matching is case-sensitive (XML): <RECT>
    // skips, <rect> imports)
    name: "tag matching is case-sensitive (XML)",
    history: makePlan([
      unsupportedEl("RECT", [rectPrim("0", "0", "5", "5")]),
      rectPrim("0", "0", "5", "5"),
    ]),
  },
  {
    // parse.test.ts:584-597 (malformed transform) + parse.ts:735-737 (a
    // group with an invalid transform skipped its whole subtree)
    name: "group with malformed transform skips its WHOLE subtree (counted once)",
    history: makePlan([
      groupEl(
        "g",
        [rectPrim("0", "0", "5", "5"), rectPrim("1", "1", "5", "5")],
        styleAttrs({ transform: tfBad("abc") }),
      ),
      rectPrim("0", "0", "5", "5"),
    ]),
  },
  {
    // parse.test.ts:497-518 (exact matrices; lists compose left-to-right —
    // "translate(10 20) scale(2)" pins the order)
    name: "transform lists compose left-to-right — the inner function first",
    history: makePlan([
      rectPrim(
        "0",
        "0",
        "10",
        "10",
        styleAttrs({
          transform: tfList(fn("rotate", "90"), fn("translate", "10", "0")),
        }),
      ),
      rectPrim(
        "0",
        "0",
        "10",
        "10",
        styleAttrs({
          transform: tfList(
            fn("skewY", "10"),
            fn("scale", "2"),
            fn("translate", "3", "4"),
            fn("rotate", "45", "10", "10"),
          ),
        }),
      ),
    ]),
  },
  {
    // parse.test.ts:610-641 (nested groups: ancestors compose OUTSIDE the
    // child's own transform — the exact-matrix fixture)
    name: "nested groups: ancestors compose OUTSIDE the child's own transform",
    history: makePlan([
      groupEl(
        "g",
        [
          groupEl(
            "g",
            [
              rectPrim(
                "0",
                "0",
                "10",
                "10",
                styleAttrs({ transform: tfList(fn("translate", "5", "0")) }),
              ),
              rectPrim("0", "0", "10", "10"),
            ],
            styleAttrs({ transform: tfList(fn("scale", "2")) }),
          ),
        ],
        styleAttrs({
          transform: tfList(fn("translate", "100", "100"), fn("rotate", "30")),
        }),
      ),
    ]),
  },
  {
    // parse.test.ts:652-658 (<a> flattens like <g> — transform composes,
    // content imports)
    name: "<a> flattens like <g>",
    history: makePlan([
      groupEl(
        "a",
        [rectPrim("0", "0", "10", "10")],
        styleAttrs({ fill: "red", transform: tfList(fn("translate", "10", "0")) }),
      ),
    ]),
  },
  {
    // parse.test.ts:192-204 (viewBox wins; min-x/min-y NOT applied — shapes
    // keep their user coordinates)
    name: "canvas: viewBox wins; min-x/min-y NOT applied",
    history: makePlan(
      [rectPrim("0", "0", "5", "5")],
      { viewBox: "-10 -20 100 100", rootWidth: "500", rootHeight: "640" },
    ),
  },
  {
    // parse.test.ts:211-235 (invalid viewBox → attribute fallback; percent
    // sizes invalid → default)
    name: "canvas: invalid viewBox falls back per dimension; percent invalid",
    history: makePlan(
      [rectPrim("0", "0", "5", "5")],
      { viewBox: "0 0 400", rootWidth: "50%", rootHeight: "480PX" },
    ),
  },
  {
    // parse.test.ts:584-606 (a malformed transform skips the element —
    // siblings survive; skip counted under the tag)
    name: "malformed transform skips the element — siblings survive",
    history: makePlan([
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({ transform: tfBad("translate(10px 0)") }),
      ),
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({ transform: tfBad("ROTATE(90)") }),
      ),
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({ transform: tfList(fn("translate", "10", "0")) }),
      ),
    ]),
  },
  {
    // parse.test.ts:145-157 (a DOM implementation that THROWS surfaces as
    // SvgParseError — no raw exception leaks)
    name: "a DOM implementation that THROWS surfaces as SvgParseError",
    history: makePlan([rectPrim("0", "0", "5", "5")], {}, "throws"),
  },
  {
    // parse.test.ts:158-169 (a DOM implementation returning no root
    // surfaces as SvgParseError)
    name: "a DOM implementation returning no root surfaces as SvgParseError",
    history: makePlan([rectPrim("0", "0", "5", "5")], {}, "null-root"),
  },
  {
    // parse.test.ts:136-143 (missing injection → SvgParseError, not a
    // TypeError)
    name: "missing injection surfaces as SvgParseError, not a TypeError",
    history: makePlan([rectPrim("0", "0", "5", "5")], {}, "missing"),
  },
  {
    // parse.test.ts:125-129 (non-SVG root — html-wrapped file — rejects)
    name: "non-SVG root rejects",
    history: {
      parser: "stub",
      root: rootPlan([rectPrim("0", "0", "5", "5")], { rootTag: "html" }),
    },
  },
  {
    // parse.test.ts:119-123 (malformed XML → parsererror root rejects)
    name: "parsererror root rejects",
    history: {
      parser: "stub",
      root: rootPlan([rectPrim("0", "0", "5", "5")], {
        rootTag: "parsererror",
      }),
    },
  },
  {
    // parse.test.ts:131-134 (zero supported shapes rejects even when skips
    // were counted)
    name: "zero supported shapes rejects even when skips were counted",
    history: makePlan([
      unsupportedEl("text"),
      rectPrim("abc", "0", "5", "5"),
    ]),
  },
  // --- PC38 §14 REJECT domains (RED half: parse.ts still accepts). Each red
  // --- history pairs the tainted element with a valid sibling so today's
  // --- outcome is a clean import — the failure is precisely "expected
  // --- SvgParseError, parser accepted". The two GREEN pins (DQ-1 scope +
  // --- DQ-2 boundary) hold before AND after the fix: they pin the reject's
  // --- read-point scope and its strict > cap.
  {
    // §14.1 DQ-1 + §14.2-1: paints on children AND the root. "re\ted" is the
    // §6.1 shape (internal control char — held by the model today); "red\r\n"
    // and "\nred" are multi-char-ref + trim-sensitive (raw-scan semantics).
    name: "DQ-1: char-ref-smuggled control whitespace in paints rejects the whole file (§14.1)",
    history: makePlan(
      [
        rectPrim("0", "0", "5", "5"),
        rectPrim("0", "0", "5", "5", styleAttrs({ fill: "re\ted" })),
        rectPrim("0", "0", "5", "5", styleAttrs({ stroke: "red\r\n" })),
      ],
      { style: styleAttrs({ fill: "\nred" }) },
    ),
  },
  {
    // §14.1 DQ-1 + §2.1.8: d is VERBATIM — a smuggled control char there is
    // exactly the §6.1 byte-identity break (valid d today: \t is a path
    // tokenizer separator, path.ts:89).
    name: "DQ-1: smuggled control whitespace in d rejects the whole file (§14.1)",
    history: makePlan([
      rectPrim("0", "0", "5", "5"),
      pathPrim("M0 0\tL10 10"),
    ]),
  },
  {
    // §14.1 DQ-1: points — the raw value carries the control char even though
    // the tokenizer treats it as a separator (valid points today).
    name: "DQ-1: smuggled control whitespace in points rejects the whole file (§14.1)",
    history: makePlan([
      rectPrim("0", "0", "5", "5"),
      polyPrim("polygon", "1\t2"),
    ]),
  },
  {
    // §14.1 DQ-1: a style declaration VALUE — the trailing tab trims away
    // today (the model never sees it), pinning that the reject scans the RAW
    // decoded style-attribute value, pre-trim (prop taint is generated).
    name: "DQ-1: smuggled control whitespace in a style declaration rejects the whole file — raw scan, pre-trim (§14.1)",
    history: makePlan([
      rectPrim("0", "0", "5", "5"),
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({ styleDecls: [decl("fill", "red\t")] }),
      ),
    ]),
  },
  {
    // §14.1 DQ-1 + parse.ts:709-715: readElementStyle reads the style values
    // BEFORE the clip/mask skip decision — a clip-skipped element's taint is
    // still read, so it still rejects.
    name: "DQ-1: a clip-skipped element's style values are still read — taint rejects (§14.1)",
    history: makePlan([
      rectPrim("0", "0", "5", "5"),
      rectPrim(
        "0",
        "0",
        "5",
        "5",
        styleAttrs({ clipPath: "url(#c)", fill: "red\t" }),
      ),
    ]),
  },
  {
    // §14 scope pin (GREEN before AND after the fix): taint in positions
    // production never reads is invisible — a transform-skipped group's
    // subtree is never walked, and a clip-skipped element's d is never read.
    // Today: the group + path skip, the rect imports → ok.
    name: "DQ-1 scope: taint in never-read positions is invisible — no rejection (GREEN pin)",
    history: makePlan([
      rectPrim("0", "0", "5", "5"),
      groupEl(
        "g",
        [rectPrim("0", "0", "5", "5", styleAttrs({ fill: "red\t" }))],
        styleAttrs({ transform: tfBad("abc") }),
      ),
      pathPrim("M0 0\tL10 10", styleAttrs({ clipPath: "url(#c)" })),
    ]),
  },
  {
    // §14.1 DQ-2 + §6.2: finite coordinates/radii over the 1e300 cap — they
    // parse today (NUMBER_RE accepts exponent form) and would overflow fmt's
    // ×1000 rounding on export.
    name: "DQ-2: a finite coordinate/radius over 1e300 rejects the whole file (§14.1)",
    history: makePlan([
      rectPrim("0", "0", "5", "5"),
      rectPrim("1e301", "0", "5", "5"),
      circlePrim("0", "0", "9.9e307"),
    ]),
  },
  {
    // §14.1 DQ-2: stroke-width is a LENGTH — the cap lives in the shared
    // length grammar (parseLengthValue), before any sign/validity check.
    name: "DQ-2: a finite stroke-width over 1e300 rejects the whole file (§14.1)",
    history: makePlan([
      rectPrim("0", "0", "5", "5"),
      rectPrim("0", "0", "5", "5", styleAttrs({ strokeWidth: "1e301" })),
    ]),
  },
  {
    // §14.1 DQ-2: points tokens — the reject fires inside the scanner, before
    // the count/validity checks (the members are clean even-token counts).
    name: "DQ-2: a finite points number over 1e300 rejects the whole file (§14.1)",
    history: makePlan([
      rectPrim("0", "0", "5", "5"),
      polyPrim("polyline", "0 0 9.9e307 9.9e307"),
    ]),
  },
  {
    // §14.1 DQ-2: viewBox tokens — the canvas would carry 1e301 today.
    name: "DQ-2: a finite viewBox number over 1e300 rejects the whole file (§14.1)",
    history: makePlan([rectPrim("0", "0", "5", "5")], {
      viewBox: "0 0 1e301 300",
    }),
  },
  {
    // §14.1 DQ-2: root width/height — the negative member falls back per
    // dimension today; DQ-2 rejects it at parse (the cap precedes the ≥ 0
    // check in the shared length grammar).
    name: "DQ-2: a finite root width/height over 1e300 rejects the whole file — negative too (§14.1)",
    history: makePlan([rectPrim("0", "0", "5", "5")], {
      rootWidth: "9.9e307",
      rootHeight: "-1e305",
    }),
  },
  {
    // §14.1 DQ-2 BOUNDARY pin (GREEN before AND after the fix): |v| = 1e300
    // exactly is NOT over the cap — the reject is strict (> not ≥). Both
    // rects import today (negative coordinates are legal).
    name: "DQ-2 boundary: |v| = 1e300 exactly stays accepted — the cap is strict > not ≥ (GREEN pin)",
    history: makePlan([
      rectPrim("1e300", "0", "5", "5"),
      rectPrim("-1e300", "0", "5", "5"),
    ]),
  },
];

// ---------------------------------------------------------------------------
// The generators — every leaf is an fc.record over primitive leaves or an
// fc.array with minLength 0, so the take-back contract holds for every fixed
// history. The recursive ones are function declarations (hoisted mutual
// recursion), depth-bounded: at most two group levels under the root (the
// 500-group fixture, parse.test.ts:171-178, is outside the generated domain).
// Unsupported elements carry primitive children ONLY: their subtrees are
// invisible by the law (counted once, never walked), so primitive children —
// the strongest detector of accidental recursion — are sufficient, and the
// restriction breaks the leaf↔unsupported construction cycle.
// ---------------------------------------------------------------------------

const geomValueArb: fc.Arbitrary<string | null> = fc.option(
  fc.oneof(
    { weight: 6, arbitrary: fc.constantFrom(...CANON_NUMS) },
    { weight: 2, arbitrary: fc.constantFrom(...PX_VALUES) },
    { weight: 3, arbitrary: fc.constantFrom(...INVALID_VALUES) },
    // PC38 §14 DQ-2: finite |v| > 1e300 — coordinates, extents, radii.
    { weight: 2, arbitrary: fc.constantFrom(...HUGE_GEOM_VALUES) },
  ),
  { nil: null, freq: 4 },
);

const dArb: fc.Arbitrary<string | null> = fc.option(
  fc.oneof(
    { weight: 5, arbitrary: fc.constantFrom(...VALID_D) },
    { weight: 2, arbitrary: fc.constantFrom(...INVALID_D) },
    // PC38 §14 DQ-1: char-ref-smuggled control whitespace in d.
    { weight: 2, arbitrary: fc.constantFrom(...SMUGGLED_D) },
  ),
  { nil: null, freq: 4 },
);

const pointsArb: fc.Arbitrary<string | null> = fc.option(
  fc.oneof(
    { weight: 5, arbitrary: fc.constantFrom(...VALID_POINTS) },
    { weight: 3, arbitrary: fc.constantFrom(...INVALID_POINTS) },
    // PC38 §14: DQ-1 smuggled control whitespace + DQ-2 huge finite tokens.
    { weight: 2, arbitrary: fc.constantFrom(...SMUGGLED_POINTS) },
    { weight: 2, arbitrary: fc.constantFrom(...HUGE_POINTS) },
  ),
  { nil: null, freq: 4 },
);

const viewBoxArb: fc.Arbitrary<string | null> = fc.option(
  fc.oneof(
    { weight: 5, arbitrary: fc.constantFrom(...VALID_VIEWBOXES) },
    { weight: 3, arbitrary: fc.constantFrom(...INVALID_VIEWBOXES) },
    // PC38 §14 DQ-2: huge finite tokens (four clean tokens each).
    { weight: 2, arbitrary: fc.constantFrom(...HUGE_VIEWBOXES) },
  ),
  { nil: null, freq: 4 },
);

const fnArb: fc.Arbitrary<{ name: string; args: string[] }> = fc.record({
  name: fc.constantFrom(...TF_NAMES),
  args: fc.array(fc.constantFrom(...CANON_NUMS), {
    minLength: 0,
    maxLength: 6,
  }),
});

const transformListArb: fc.Arbitrary<TransformPlan> = fc.record({
  flavor: fc.constant("list" as const),
  fns: fc.array(fnArb, { minLength: 0, maxLength: 4 }),
});

const malformedTransformArb: fc.Arbitrary<TransformPlan> = fc.record({
  flavor: fc.constant("malformed" as const),
  text: fc.constantFrom(...MALFORMED_TRANSFORMS),
});

const transformPlanArb: fc.Arbitrary<TransformPlan | null> = fc.option(
  fc.oneof(
    { weight: 5, arbitrary: transformListArb },
    { weight: 2, arbitrary: malformedTransformArb },
  ),
  { nil: null, freq: 4 },
);

const styleAttrsArb: fc.Arbitrary<StyleAttrs> = fc.record({
  // PC38 §14 DQ-1: paints carry the char-ref-smuggled control whitespace.
  fill: fc.option(
    fc.oneof(
      { weight: 8, arbitrary: fc.constantFrom(...PAINT_VALUES) },
      { weight: 2, arbitrary: fc.constantFrom(...SMUGGLED_PAINTS) },
    ),
    { nil: null, freq: 4 },
  ),
  stroke: fc.option(
    fc.oneof(
      { weight: 8, arbitrary: fc.constantFrom(...PAINT_VALUES) },
      { weight: 2, arbitrary: fc.constantFrom(...SMUGGLED_PAINTS) },
    ),
    { nil: null, freq: 4 },
  ),
  // PC38 §14 DQ-2: stroke-width is a length — huge finite members reject.
  strokeWidth: fc.option(
    fc.oneof(
      { weight: 8, arbitrary: fc.constantFrom(...LENGTH_VALUES) },
      { weight: 2, arbitrary: fc.constantFrom(...HUGE_LENGTH_VALUES) },
    ),
    { nil: null, freq: 4 },
  ),
  fillOpacity: fc.option(fc.constantFrom(...OPACITY_VALUES), {
    nil: null,
    freq: 4,
  }),
  strokeOpacity: fc.option(fc.constantFrom(...OPACITY_VALUES), {
    nil: null,
    freq: 4,
  }),
  fillRule: fc.option(fc.constantFrom(...FILLRULE_VALUES), {
    nil: null,
    freq: 4,
  }),
  clipPath: fc.option(fc.constantFrom(...CLIP_VALUES), { nil: null, freq: 4 }),
  mask: fc.option(fc.constantFrom(...CLIP_VALUES), { nil: null, freq: 4 }),
  styleDecls: fc.array(
    fc.record({
      // PC38 §14 DQ-1: declaration props (rare) + values carry the smuggled
      // control whitespace — the whole style-attribute value is the surface.
      prop: fc.oneof(
        { weight: 9, arbitrary: fc.constantFrom(...DECL_PROPS) },
        { weight: 1, arbitrary: fc.constantFrom(...SMUGGLED_DECL_PROPS) },
      ),
      value: fc.oneof(
        { weight: 8, arbitrary: fc.constantFrom(...DECL_VALUES) },
        { weight: 2, arbitrary: fc.constantFrom(...SMUGGLED_DECL_VALUES) },
      ),
    }),
    { minLength: 0, maxLength: 3 },
  ),
  transform: transformPlanArb,
});

const primitiveArb: fc.Arbitrary<PrimitivePlan> = fc.oneof(
  {
    weight: 1,
    arbitrary: fc.record({
      tag: fc.constant("rect" as const),
      style: styleAttrsArb,
      geom: fc.record({
        x: geomValueArb,
        y: geomValueArb,
        width: geomValueArb,
        height: geomValueArb,
      }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      tag: fc.constant("circle" as const),
      style: styleAttrsArb,
      geom: fc.record({ cx: geomValueArb, cy: geomValueArb, r: geomValueArb }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      tag: fc.constant("ellipse" as const),
      style: styleAttrsArb,
      geom: fc.record({
        cx: geomValueArb,
        cy: geomValueArb,
        rx: geomValueArb,
        ry: geomValueArb,
      }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      tag: fc.constant("line" as const),
      style: styleAttrsArb,
      geom: fc.record({
        x1: geomValueArb,
        y1: geomValueArb,
        x2: geomValueArb,
        y2: geomValueArb,
      }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      tag: fc.constant("path" as const),
      style: styleAttrsArb,
      geom: fc.record({ d: dArb }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      tag: fc.constant("polygon" as const),
      style: styleAttrsArb,
      geom: fc.record({ points: pointsArb }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      tag: fc.constant("polyline" as const),
      style: styleAttrsArb,
      geom: fc.record({ points: pointsArb }),
    }),
  },
);

const unsupportedArb: fc.Arbitrary<UnsupportedPlan> = fc.record({
  tag: fc.constantFrom(...UNSUPPORTED_TAGS),
  style: styleAttrsArb,
  children: fc.array(primitiveArb, { minLength: 0, maxLength: 3 }),
});

function leafArb(): fc.Arbitrary<ElPlan> {
  return fc.oneof(
    { weight: 7, arbitrary: primitiveArb },
    { weight: 3, arbitrary: unsupportedArb },
  );
}

function elArb(depth: number): fc.Arbitrary<ElPlan> {
  if (depth <= 0) return leafArb();
  return fc.oneof(
    { weight: 5, arbitrary: leafArb() },
    { weight: 3, arbitrary: groupArb(depth) },
  );
}

function groupArb(depth: number): fc.Arbitrary<GroupPlan> {
  return fc.record({
    tag: fc.constantFrom("g", "a"),
    style: styleAttrsArb,
    children: fc.array(elArb(depth - 1), { minLength: 0, maxLength: 3 }),
  });
}

const rootArb: fc.Arbitrary<RootPlan> = fc.record({
  rootTag: fc.oneof(
    { weight: 20, arbitrary: fc.constant("svg" as const) },
    { weight: 1, arbitrary: fc.constantFrom("html", "parsererror", "HTML") },
  ),
  style: styleAttrsArb,
  viewBox: viewBoxArb,
  // PC38 §14 DQ-2: root width/height — huge finite members reject (the
  // negative member falls back per dimension today; the cap precedes the
  // ≥ 0 check in the shared length grammar).
  rootWidth: fc.option(
    fc.oneof(
      { weight: 8, arbitrary: fc.constantFrom(...ROOT_SIZES) },
      { weight: 2, arbitrary: fc.constantFrom(...HUGE_ROOT_SIZES) },
    ),
    { nil: null, freq: 4 },
  ),
  rootHeight: fc.option(
    fc.oneof(
      { weight: 8, arbitrary: fc.constantFrom(...ROOT_SIZES) },
      { weight: 2, arbitrary: fc.constantFrom(...HUGE_ROOT_SIZES) },
    ),
    { nil: null, freq: 4 },
  ),
  children: fc.array(elArb(2), { minLength: 0, maxLength: 8 }),
});

const importPlanArb: fc.Arbitrary<ImportPlan> = fc.record({
  parser: fc.oneof(
    { weight: 20, arbitrary: fc.constant("stub" as const) },
    {
      weight: 1,
      arbitrary: fc.constantFrom("throws", "null-root", "missing"),
    },
  ),
  root: rootArb,
});

// ---------------------------------------------------------------------------
// The driver — runs one plan through production behind the injected parser.
// The stub implements the documented structural surface (parse.ts:134-157)
// EXACTLY: Map lookup (exact, case-sensitive), element-only children,
// documentElement. The hostile flavors replay parse.test.ts:136-169.
// ---------------------------------------------------------------------------

/** The text the driver passes — inert for the stub parser (it ignores it);
 *  non-empty, so the documented pre-check never fires. The text-level
 *  pre-checks stay fixture-pinned (parse.test.ts:114-123). */
const INERT_TEXT = "<svg/>";

function materializeTransform(plan: TransformPlan): string {
  if (plan.flavor === "malformed") return plan.text;
  return plan.fns
    .map((entry) => `${entry.name}(${entry.args.join(" ")})`)
    .join(" ");
}

function styleAttrsToAttrMap(style: StyleAttrs): Map<string, string> {
  const attrs = new Map<string, string>();
  if (style.fill !== null) attrs.set("fill", style.fill);
  if (style.stroke !== null) attrs.set("stroke", style.stroke);
  if (style.strokeWidth !== null) {
    attrs.set("stroke-width", style.strokeWidth);
  }
  if (style.fillOpacity !== null) {
    attrs.set("fill-opacity", style.fillOpacity);
  }
  if (style.strokeOpacity !== null) {
    attrs.set("stroke-opacity", style.strokeOpacity);
  }
  if (style.fillRule !== null) attrs.set("fill-rule", style.fillRule);
  if (style.clipPath !== null) attrs.set("clip-path", style.clipPath);
  if (style.mask !== null) attrs.set("mask", style.mask);
  if (style.styleDecls.length > 0) {
    attrs.set(
      "style",
      style.styleDecls.map((d) => `${d.prop}: ${d.value}`).join(";"),
    );
  }
  if (style.transform !== null) {
    attrs.set("transform", materializeTransform(style.transform));
  }
  return attrs;
}

function stubElement(
  tagName: string,
  attrs: Map<string, string>,
  children: SvgXmlElement[],
): SvgXmlElement {
  return {
    tagName,
    getAttribute(name: string): string | null {
      return attrs.get(name) ?? null;
    },
    children,
  };
}

function primitiveGeomEntries(
  el: PrimitivePlan,
): ReadonlyArray<[string, string | null]> {
  switch (el.tag) {
    case "rect":
      return [
        ["x", el.geom.x],
        ["y", el.geom.y],
        ["width", el.geom.width],
        ["height", el.geom.height],
      ];
    case "circle":
      return [
        ["cx", el.geom.cx],
        ["cy", el.geom.cy],
        ["r", el.geom.r],
      ];
    case "ellipse":
      return [
        ["cx", el.geom.cx],
        ["cy", el.geom.cy],
        ["rx", el.geom.rx],
        ["ry", el.geom.ry],
      ];
    case "line":
      return [
        ["x1", el.geom.x1],
        ["y1", el.geom.y1],
        ["x2", el.geom.x2],
        ["y2", el.geom.y2],
      ];
    case "path":
      return [["d", el.geom.d]];
    case "polygon":
    case "polyline":
      return [["points", el.geom.points]];
  }
}

function elToStub(el: ElPlan): SvgXmlElement {
  const attrs = styleAttrsToAttrMap(el.style);
  if (isPrimitivePlan(el)) {
    for (const [name, value] of primitiveGeomEntries(el)) {
      if (value !== null) attrs.set(name, value);
    }
    return stubElement(el.tag, attrs, []);
  }
  return stubElement(el.tag, attrs, el.children.map(elToStub));
}

function rootToStub(root: RootPlan): SvgXmlElement {
  const attrs = styleAttrsToAttrMap(root.style);
  if (root.viewBox !== null) attrs.set("viewBox", root.viewBox);
  if (root.rootWidth !== null) attrs.set("width", root.rootWidth);
  if (root.rootHeight !== null) attrs.set("height", root.rootHeight);
  return stubElement(root.rootTag, attrs, root.children.map(elToStub));
}

function makeOptions(plan: ImportPlan): SvgParseOptions {
  switch (plan.parser) {
    case "stub": {
      const documentElement = rootToStub(plan.root);
      class StubParser {
        parseFromString(): SvgXmlDocument {
          return { documentElement };
        }
      }
      return { DOMParser: StubParser };
    }
    case "throws": {
      class ThrowingParser {
        parseFromString(): never {
          throw new RangeError("boom");
        }
      }
      return {
        DOMParser: ThrowingParser as unknown as SvgDomParserConstructor,
      };
    }
    case "null-root": {
      class NullRootParser {
        parseFromString(): SvgXmlDocument {
          return { documentElement: null };
        }
      }
      return { DOMParser: NullRootParser };
    }
    case "missing":
      return {} as unknown as SvgParseOptions;
  }
}

/** Production Shape → the normalized observation shape (ids kept, transforms
 *  -0-normalized, style fields explicit). */
function normalizeShape(shape: Shape): NormShape {
  const style: NormStyle = {
    fill: shape.style.fill,
    stroke: shape.style.stroke,
    strokeWidth: shape.style.strokeWidth,
    fillOpacity: shape.style.fillOpacity,
    strokeOpacity: shape.style.strokeOpacity,
  };
  const transform = normalizeTransform(shape.transform);
  switch (shape.kind) {
    case "rect":
      return { kind: "rect", id: shape.id, x: shape.x, y: shape.y, width: shape.width, height: shape.height, style, transform };
    case "ellipse":
      return { kind: "ellipse", id: shape.id, cx: shape.cx, cy: shape.cy, rx: shape.rx, ry: shape.ry, style, transform };
    case "line":
      return { kind: "line", id: shape.id, x1: shape.x1, y1: shape.y1, x2: shape.x2, y2: shape.y2, style, transform };
    case "path":
      return { kind: "path", id: shape.id, d: shape.d, fillRule: shape.fillRule, style, transform };
    case "polygon":
      return { kind: "polygon", id: shape.id, points: shape.points, style, transform };
    case "polyline":
      return { kind: "polyline", id: shape.id, points: shape.points, style, transform };
  }
}

function normalizeResult(result: SvgParseResult): ModelResult {
  return {
    outcome: "ok",
    canvas: {
      width: result.document.canvas.width,
      height: result.document.canvas.height,
    },
    shapes: result.document.shapes.map(normalizeShape),
    skipped: normalizeSkipped(result.skipped.kinds),
  };
}

// ---------------------------------------------------------------------------
// The oracle.
// ---------------------------------------------------------------------------

const IMPORT_LAW =
  "every imported document equals the independently simulated import";

oracleProperty({
  id: "svg-import-surface-fidelity",
  law: {
    statement:
      "For every injected-parser flavor and every generated document tree " +
      "(supported and unsupported tags, presentation attributes + inline " +
      "declarations, transform lists and malformed transforms, nested " +
      "groups), parseSvgDocument's public result equals the independent " +
      "model's prediction: a non-stub parser, a non-<svg> root, or zero " +
      "supported shapes surfaces as SvgParseError and nothing else; on " +
      "success the canvas is the viewBox w/h when positive (min-x/min-y " +
      "never applied), else the per-dimension width/height attributes, else " +
      "800×600; every supported primitive imports with its geometry (absent " +
      "attributes → the SVG initial 0; malformed or negative-extent/radius " +
      "values skip), style resolved through the §2.1.6 cascade (presentation " +
      "attributes, then inline declarations; the style attribute outranks; " +
      "later declarations win; !important stripped; opacities clamped to " +
      "[0,1]; invalid declarations fall through), fill-rule inherited " +
      "through groups, world transforms composed left-to-right (the child's " +
      "own transform first, ancestors outside), group paint inherited the " +
      "way SVG renders it, the root's own paint seeding inheritance while " +
      "its transform/clip/mask are ignored; clip-path/mask references skip " +
      "the element; unimported tags count once with their children " +
      "invisible; a malformed transform skips the whole subtree counted " +
      "once; ids are dense s1, s2, … — burned only by successful shapes; " +
      "and d is stored VERBATIM. Two §14 reject domains kill the WHOLE file " +
      "with SvgParseError at the read points production reads them: (DQ-1) " +
      "any attribute value that DECODES to contain a literal \\t, \\n or " +
      "\\r — char-ref-smuggled control whitespace on the §14.2-1 surface " +
      "(paints, d, points, style declarations incl. props; the raw decoded " +
      "value, pre-trim; the root's never-read transform and never-walked " +
      "subtrees carry no reject surface); (DQ-2) any parsed FINITE number " +
      "with |v| > 1e300 (the grammar's provably-safe cap) — coordinates, " +
      "extents, radii, stroke-width, points/viewBox tokens, root " +
      "width/height; d stays verbatim (§14.2-2) and non-finite tokens " +
      "(1e999) stay on their recorded invalid/skip paths.",
    authority:
      "parse.ts header (:1-74: full import fidelity for the supported " +
      "subset, honest counted skips, every standard transform syntax + " +
      "left-to-right lists, <g> flattening with style/fill-rule inheritance " +
      "as a recorded judgment, style import, viewBox-wins canvas, typed-" +
      "error contract) + the JSDoc at every rule site (readNumberAttr " +
      ":212-216, parseTransformList :231-245, parsePointsValue :344-348, " +
      "parseInlineStyle :391, readElementStyle :415, resolveCanvas " +
      ":522-529, buildShape :564-570, walkChildren :686-695, parseSvgDocument " +
      ":773-784) + geometry.ts:71-178 (mul applies b first; translate/" +
      "scale/rotateDeg/rotationAround/skewXDeg/skewYDeg formulas) + model.ts " +
      "DEFAULT_STYLE :45-58, createShapeIdFactory :152-163, DEFAULT_CANVAS " +
      ":396-397 + docs/svg-editor-plan.md §4.2 + §2.1.6/§2.1.8 + docs/" +
      "oracles-summary.md §14.1 (the DQ-1/DQ-2 REJECT decisions) + §14.2 " +
      "interpretations 1–2 (the reject surfaces; the 1e300 cap) + §6.1/§6.2 " +
      "(the probes behind them) + the parse.test.ts fixture pins (every " +
      "fixed history below cites its fixture).",
    limits:
      "Not established: text-level pre-checks (empty/whitespace input, " +
      "malformed XML → parsererror) are fixture-pinned (parse.test.ts:114-123), " +
      "not generated — the stub parser makes text inert; the real-DOMParser " +
      "path (jsdom/browser) is pinned by parse.test.ts + the compile-time " +
      "browser typecheck (:101-110) + the round-trip oracle's jsdom drive — " +
      "this oracle drives the documented structural injection surface " +
      "(parse.ts:134-157) with a stub; generated attribute values come from " +
      "controlled canonical/invalid alphabets — the lenient tokenizer's full " +
      "breadth (e.g. points scanning \"1.2.3\" as 1.2+.3) is fixture-pinned " +
      "and off-alphabet; d-validity and malformed-transform texts are " +
      "curated fixture-validated sets (parse.test.ts:290-322, :584-597), " +
      "not a generated path grammar; group nesting is bounded ≤3 under the " +
      "root (the 500-group fixture :171-178 is outside the generated " +
      "domain); transform args are generated as whole canonical numbers " +
      "(materialization never needs separator variety beyond spaces); " +
      "hostile-parser messages are compared at class/name level only " +
      "(parse.test.ts:145-169 checks the class); ids are per-import (s1, " +
      "s2, … fresh every call); ±0 affine components are normalized on both " +
      "sides (the round-trip oracle's precedent). The §14 reject domains " +
      "are generated only where the FIXED parser can see them: href is " +
      "listed in §14.2-1 but parse.ts NEVER reads it (the injected DOM " +
      "surface — parse.ts:134-140 — has no attribute enumeration), so a " +
      "control char there is invisible before AND after the fix and no " +
      "expectation is generated for it (recorded judgment — the decision's " +
      "purpose, \"the model never holds them\", is unviolated: href never " +
      "enters the model); numeric surfaces (geometry/viewBox/transform/" +
      "opacity) tokenize \\t/\\n/\\r as ordinary separators (parse.ts:167 " +
      "WS set) and the model holds no strings from them, so no DQ-1 " +
      "members are generated there; DQ-2 excludes d (§14.2-2 — verbatim, " +
      "never flows through fmt), opacity (clamped to [0,1] before export — " +
      "no overflow path), transform args and declaration values (outside " +
      "the §14.2-2 surface list — the existing \"translate(1e999 0)\" " +
      "stays malformed/skip: non-finite tokens are not magnitude-checked); " +
      "magnitude members are kept clean (no trailing garbage; points/" +
      "viewBox even-token) so the reject's placement relative to the " +
      "unit/count/validity checks is unambiguous.",
  },
  histories: {
    arbitrary: importPlanArb,
    runs: 40,
    fixedSeeds: [1],
    fixed,
  },
  model: (plan): ModelResult => modelSimulate(plan),
  driver: (plan, observe) => {
    try {
      observe(
        "parse",
        normalizeResult(parseSvgDocument(INERT_TEXT, makeOptions(plan))),
      );
    } catch (err) {
      // The error contract is part of the law: only SvgParseError escapes.
      // A leak is RECORDED as an observation (UnexpectedError) so the check
      // judges it — an error escaping the driver would be a setup error and
      // could hide an earlier violation.
      observe("parse", {
        outcome: "error",
        errorName:
          err instanceof SvgParseError ? "SvgParseError" : "UnexpectedError",
      });
    }
  },
  check: (_plan, observations, expected) => {
    const actual = observations.find(
      (observation) => observation.checkpoint === "parse",
    )?.value;
    return differs("parse", IMPORT_LAW, actual, expected) ?? pass;
  },
  calibrations: [
    {
      name: "ids burn on skipped elements (parse.ts:569 violated)",
      law: IMPORT_LAW,
      history: {
        fixed: "garbage geometry and malformed d skip — ids stay dense",
      },
      corrupt: (trace) => {
        const observation = trace.find(
          (candidate) => candidate.checkpoint === "parse",
        );
        const value = observation?.value as ModelResult | undefined;
        if (value === undefined || value.outcome !== "ok") return undefined;
        return trace.map((candidate) =>
          candidate === observation
            ? {
                ...candidate,
                value: {
                  ...value,
                  shapes: value.shapes.map((shape, index) => ({
                    ...shape,
                    id: `s${index + 3}`,
                  })),
                },
              }
            : candidate,
        );
      },
    },
    {
      name: "a clipped element escapes the skip record (parse.ts:712-715 violated)",
      law: IMPORT_LAW,
      history: {
        fixed:
          "clip-path/mask references skip; 'none' imports; inline declarations count",
      },
      corrupt: (trace) => {
        const observation = trace.find(
          (candidate) => candidate.checkpoint === "parse",
        );
        const value = observation?.value as ModelResult | undefined;
        if (value === undefined || value.outcome !== "ok") return undefined;
        if (value.skipped.count < 1) return undefined;
        return trace.map((candidate) =>
          candidate === observation
            ? {
                ...candidate,
                value: {
                  ...value,
                  skipped: {
                    count: value.skipped.count - 1,
                    kinds: value.skipped.kinds.map(
                      ([tag, n]) => [tag, n - 1] as const,
                    ),
                  },
                },
              }
            : candidate,
        );
      },
    },
    {
      name: "a doctored world transform is rejected (composition-order bug shape)",
      law: IMPORT_LAW,
      history: {
        fixed:
          "transform lists compose left-to-right — the inner function first",
      },
      corrupt: (trace) => {
        const observation = trace.find(
          (candidate) => candidate.checkpoint === "parse",
        );
        const value = observation?.value as ModelResult | undefined;
        if (value === undefined || value.outcome !== "ok") return undefined;
        return trace.map((candidate) =>
          candidate === observation
            ? {
                ...candidate,
                value: {
                  ...value,
                  shapes: value.shapes.map((shape, index) => {
                    if (index !== 0) return shape;
                    const transform = [...shape.transform];
                    const e = transform[4];
                    if (e === undefined) return shape;
                    transform[4] = e + 1;
                    return { ...shape, transform };
                  }),
                },
              }
            : candidate,
        );
      },
    },
    {
      name: "the style attribute does not outrank presentation attributes (§2.1.6 cascade violated)",
      law: IMPORT_LAW,
      history: {
        fixed:
          "style attribute outranks presentation attributes; later decls win; !important stripped",
      },
      corrupt: (trace) => {
        const observation = trace.find(
          (candidate) => candidate.checkpoint === "parse",
        );
        const value = observation?.value as ModelResult | undefined;
        if (value === undefined || value.outcome !== "ok") return undefined;
        return trace.map((candidate) =>
          candidate === observation
            ? {
                ...candidate,
                value: {
                  ...value,
                  shapes: value.shapes.map((shape, index) =>
                    index === 0
                      ? { ...shape, style: { ...shape.style, fill: "red" } }
                      : shape,
                  ),
                },
              }
            : candidate,
        );
      },
    },
    {
      name: "a group's skipped subtree inflates the toast (counting children)",
      law: IMPORT_LAW,
      history: {
        fixed:
          "group with malformed transform skips its WHOLE subtree (counted once)",
      },
      corrupt: (trace) => {
        const observation = trace.find(
          (candidate) => candidate.checkpoint === "parse",
        );
        const value = observation?.value as ModelResult | undefined;
        if (value === undefined || value.outcome !== "ok") return undefined;
        return trace.map((candidate) =>
          candidate === observation
            ? {
                ...candidate,
                value: {
                  ...value,
                  skipped: {
                    count: value.skipped.count + 1,
                    kinds: value.skipped.kinds.map(
                      ([tag, n]) => [tag, n + 1] as const,
                    ),
                  },
                },
              }
            : candidate,
        );
      },
    },
  ],
  owns: ["src/parse.ts"],
});