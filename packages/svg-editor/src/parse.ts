// SVG text → EditorDocument import (step 6.8, stage S4; design:
// docs/svg-editor-plan.md §4.2 + the P2 fidelity rows §2.1.8/§2.1.6).
//
// FULL import fidelity for the supported subset, honest counted skips for the
// rest (§4.2):
//   - kinds: rect, circle (→ ellipse, rx=ry), ellipse, line, path (d
//     VERBATIM + fill-rule), polygon, polyline (points tolerant of
//     whitespace/comma separation).
//   - transform: EVERY standard syntax — translate, scale, rotate(a[,cx,cy]),
//     skewX, skewY, matrix — and transform LISTS composed left-to-right (the
//     mul(a, b)-applies-b-first convention of geometry.ts).
//   - <g> flattening (§2.1.8): group transforms compose into descendant
//     primitives, nested groups included. Presentation style AND fill-rule
//     inherit through groups the way SVG renders them (recorded judgment —
//     the plan is silent on inheritance, and ignoring it would silently
//     repaint <g fill="…">-wrapped content, a bug a user would hit).
//   - style: fill/stroke/stroke-width/fill-opacity/stroke-opacity from
//     presentation attributes AND inline style declarations (§2.1.6 — five
//     properties); the style attribute outranks presentation attributes (CSS
//     cascade); invalid declarations fall through to the next source instead
//     of killing the element.
//   - skipped + counted (never silently dropped): text, image, use, defs
//     (the whole block, counted once), clip-path/mask-REFERENCING elements,
//     foreignObject, malformed d/points/transform/geometry — and ANY other
//     unimported element (title, metadata, nested svg, …). The parser returns
//     { count, kinds } for the UI's counted toast (S11); it formats no
//     strings itself (i18n removed, §5.3).
//
// The DOMParser is INJECTED (§4.2 — browser: window.DOMParser at the S11
// boundary; tests: jsdom's). The package stays DOM-free at module scope:
// only structural interfaces (SvgXmlElement/…) are used, satisfied by any
// DOM implementation; the browser parser's structural compatibility is
// compile-time pinned in parse.test.ts.
//
// Error contract: the ONLY error that escapes parseSvgDocument is
// SvgParseError — malformed input, non-SVG root, zero supported shapes, the
// §14 boundary rejects (DQ-1/DQ-2 below), missing injection, and even
// unexpected internal failures (stack overflow on absurd nesting, a hostile
// DOM implementation) are converted. Per-element problems never throw: they
// skip + count (§4.2); the §14 rejects are the ONE exception — whole-file
// fatal. On failure the caller's document is untouched.
//
// §14 import-boundary rejects (TODO PC38; docs/oracles-summary.md §14.1 +
// interpretations 1–2) — the documented authority for both, for future laws.
// Each rejects the WHOLE file with a fatal SvgParseError, at the read points
// production reads them (the import-surface oracle states the same law over
// generated documents):
//   - DQ-1 control-whitespace smuggling: an attribute value the model holds
//     that DECODES — raw, PRE-TRIM — to contain \t, \n or \r. XML
//     attribute-value normalization turns literal control chars into spaces
//     (§14.3a, probe-verified), so ONLY character references
//     (&#9;/&#10;/&#13;) deliver them; the model never holds them. Surfaces
//     (§14.2-1, as the parser reads them): the fill/stroke paint attributes,
//     the WHOLE style-attribute value (every declaration's prop AND value —
//     "stroke\r" trims toward a known prop, so a per-declaration post-trim
//     scan would miss it; the raw attribute scan does not), and d/points at
//     buildShape reach. Scanned for EVERY walked element, root included,
//     BEFORE the clip/mask + transform skip decisions — a clip-skipped
//     element's paint taint still rejects. Positions the parser never reads
//     carry no taint and never reject: the root's own transform, subtrees of
//     skipped elements, and href (§14.2-1 lists it, but the injected DOM
//     surface has no attribute enumeration — parse.ts never reads href;
//     recorded judgment). Numeric surfaces are NOT scanned either: they
//     tokenize \t/\n/\r as ordinary separators and the model holds no
//     strings from them.
//   - DQ-2 pathological magnitudes: a parsed number that is FINITE with
//     |v| > 1e300 — STRICT > (|v| = 1e300 exactly is accepted), gated on
//     FINITENESS ("1e999" → Infinity keeps its recorded invalid/skip
//     verdict). The cap is the grammar's provably-safe 1e300 (§6.2:
//     1e300·1000 < Number.MAX_VALUE ≈ 1.8e308, so fmt's ×1000 rounding can
//     never emit "Infinity"). Surfaces (§14.2-2): geometry
//     coordinates/extents/radii (readNumberAttr) + stroke-width + root
//     width/height (the shared length grammar's call sites — the cap
//     precedes every sign/extent/validity check, so "-1e305" rejects too),
//     and points/viewBox tokens (inside the scanner, before the
//     count/validity checks). Root width/height are read UNCONDITIONALLY —
//     even when a valid viewBox wins and the attributes would be ignored.
//     EXCLUDED: d (§2.1.8 verbatim — never flows through fmt), opacities
//     (clamped [0,1] before export), transform args, other declaration
//     values (outside §14.2-2's surface list).
//
// Recorded judgments beyond the plan's literal text (operator asleep — best
// judgment, all undoable, all in the commit bodies):
//   - lenient number grammar shared with path.ts ("5.", ".5", "1e2");
//     geometry/length values additionally accept a "px" suffix
//     (case-insensitive); "%" and other units are invalid.
//   - present-but-unparseable geometry/transform/points/d → element skipped
//     (SVG error rule: "the element shall not render"); ABSENT geometry
//     attributes → the SVG initial value 0 (spec-literal — e.g. <rect/> is
//     imported as a zero-size rect rather than dropped).
//   - negative rect width/height or negative r/rx/ry → skipped (spec error:
//     the element does not render). Negative COORDINATES are legal.
//   - canvas size: viewBox wins (its w/h are the user-space extent);
//     fallback width/height attributes per dimension (unitless|px, finite,
//     ≥ 0); else the §4.2 default 800×600. viewBox min-x/min-y are NOT
//     applied (no translate-on-import — shapes keep their user coordinates).
//     Import does NOT clamp to the 16–8192 UI bounds (§5.2) — import is
//     faithful; the canvas-size setting is where clamping lives.
//   - <a> flattens like <g> (not in the plan's skip list; content fidelity).
//   - fill-rule: presentation attribute OR inline style declaration OR
//     inherited from groups (it is an inheritable CSS property); invalid
//     values → the "nonzero" default.
//   - clip-path="none" / mask="none" are NOT references (import); any other
//     value skips the element (importing it unclipped would lie about its
//     appearance — the counted toast keeps the parser honest).
//   - empty/whitespace-only transform attribute → identity (valid per spec).
//   - transform function names are case-sensitive (XML/SVG spec): "ROTATE(90)"
//     is malformed → element skipped. Element tag matching is case-sensitive
//     for the same reason (<RECT> is not a rect).
//   - zero supported shapes → SvgParseError (§4.2 literal: error toast,
//     document untouched — even when skips were counted).
//   - ids: a fresh createShapeIdFactory per import ("s1", "s2", … in document
//     order — §4.2); ids are assigned only to shapes that import successfully
//     (no burned ids — the S3 draw-tool burn hazard does not apply here).

import {
  mul,
  rotateDeg,
  rotationAround,
  scale as scaleMatrix,
  skewXDeg,
  skewYDeg,
  translate as translateMatrix,
} from "./geometry";
import {
  createDefaultStyle,
  createShapeIdFactory,
  DEFAULT_CANVAS_HEIGHT,
  DEFAULT_CANVAS_WIDTH,
  IDENTITY_MATRIX,
  type EditorDocument,
  type Matrix6,
  type PathShape,
  type Shape,
  type Style,
} from "./model";
import { parsePath, PathParseError } from "./path";

/** The fill-rule values a PathShape carries (§2.1.8). */
export type FillRule = PathShape["fillRule"];

// ---------------------------------------------------------------------------
// Typed errors + result surface (§4.2 — the UI toasts from these, never from
// leaked raw exceptions)
// ---------------------------------------------------------------------------

/** Typed import failure — the only error class parseSvgDocument throws. */
export class SvgParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SvgParseError";
  }
}

/** What the parser did NOT import — fuel for the §4.2 counted skip toast. */
export interface SvgSkipInfo {
  /** Total skipped elements. */
  readonly count: number;
  /** Skipped elements per tag name (malformed primitives count under their tag). */
  readonly kinds: Readonly<Record<string, number>>;
}

/** Successful import: the document + the honest skip record. */
export interface SvgParseResult {
  readonly document: EditorDocument;
  readonly skipped: SvgSkipInfo;
}

// ---------------------------------------------------------------------------
// §14 import-boundary rejects (TODO PC38 — module header is the full
// authority; docs/oracles-summary.md §14.1). Both are FATAL whole-file
// SvgParseErrors at the read points production reads them — never per-element
// skips. The import-surface oracle states the same law over generated
// documents; the messages name the SURFACE, never the payload.
// ---------------------------------------------------------------------------

/**
 * §14 DQ-1: the three control characters XML character references can smuggle
 * past attribute-value normalization (§14.3a — literal control chars in a
 * source attribute value normalize to space, so ONLY char refs like
 * &#9;/&#10;/&#13; deliver them to the model).
 */
const CTRL_WS_RE = /[\t\n\r]/;

/**
 * §14 DQ-2 cap: the grammar's provably-safe 1e300 (§6.2: 1e300·1000 <
 * Number.MAX_VALUE ≈ 1.8e308 — fmt's ×1000 rounding can never emit
 * "Infinity"). STRICT (>, not ≥) and gated on FINITENESS: non-finite tokens
 * ("1e999" → Infinity) keep their recorded invalid/skip verdicts.
 */
const MAGNITUDE_CAP = 1e300;

/**
 * DQ-1: reject when a RAW (pre-trim) decoded attribute value contains
 * smuggled control whitespace. The scan is raw because the taint lives in the
 * raw value — a per-declaration post-trim scan would miss prop taint
 * ("stroke\r") and trimmable leading/trailing control chars ("red\t").
 */
function rejectSmuggledControlWs(name: string, raw: string | null): void {
  if (raw !== null && CTRL_WS_RE.test(raw)) {
    throw new SvgParseError(
      `smuggled control whitespace (char-ref-decoded tab/LF/CR) in attribute "${name}"`,
    );
  }
}

/** DQ-2: reject a parsed number that is finite with |v| > 1e300 (strict). */
function rejectHugeMagnitude(name: string, value: number): void {
  if (Number.isFinite(value) && Math.abs(value) > MAGNITUDE_CAP) {
    throw new SvgParseError(
      `finite magnitude over the 1e300 cap in attribute "${name}"`,
    );
  }
}

// ---------------------------------------------------------------------------
// The injected DOM surface (§4.2 — structural, so the package needs no DOM
// types at runtime and any DOM implementation satisfies it)
// ---------------------------------------------------------------------------

/** One element of the parsed XML tree — the surface parse.ts traverses. */
export interface SvgXmlElement {
  readonly tagName: string;
  getAttribute(qualifiedName: string): string | null;
  /** Element children only (comments/text nodes excluded — DOM semantics). */
  readonly children: ArrayLike<SvgXmlElement>;
}

/** The parse result document — `documentElement` is all the parser reads. */
export interface SvgXmlDocument {
  readonly documentElement: SvgXmlElement | null;
}

/**
 * The injected DOMParser constructor. `parseFromString` is called with
 * "application/xml" — the mode every implementation (browsers, jsdom) parses
 * as strict XML (well-formedness failures surface as a `parsererror`
 * documentElement, which the root check rejects).
 */
export interface SvgDomParserConstructor {
  new (): {
    parseFromString(source: string, type: string): SvgXmlDocument;
  };
}

export interface SvgParseOptions {
  readonly DOMParser: SvgDomParserConstructor;
}

// ---------------------------------------------------------------------------
// Lenient number/separator tokenizing (same philosophy as path.ts — recorded)
// ---------------------------------------------------------------------------

const WS = new Set([" ", "\t", "\n", "\r", "\f"]);

/** SVG number grammar, lenient — identical to path.ts's d tokenizer. */
const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

/** Skip whitespace and commas (SVG comma-wsp); return the next index. */
function skipSeparators(s: string, i: number): number {
  let j = i;
  while (j < s.length) {
    const ch = s.charAt(j);
    if (WS.has(ch) || ch === ",") j += 1;
    else break;
  }
  return j;
}

function isLetter(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");
}

/** Scan one number at `i` (no separator skipping); null when none starts there. */
function scanNumber(
  s: string,
  i: number,
): { value: number; end: number } | null {
  const match = NUMBER_RE.exec(s.slice(i));
  if (match === null) return null;
  const text = match[0];
  return { value: Number(text), end: i + text.length };
}

/**
 * A length/number attribute or declaration value: lenient number + optional
 * "px" suffix (case-insensitive, whitespace allowed before the unit), nothing
 * else. undefined = invalid (garbage, "%", "pt", trailing junk, non-finite).
 *
 * The §14 DQ-2 cap check is NOT here — it lives at the call sites whose
 * surfaces §14.2-2 enumerates (readNumberAttr, stroke-width, parseSizeAttribute)
 * and at the token scanners (parsePointsValue, parseNumberList); opacities
 * parse through here too but are clamped to [0,1] and cap-excluded.
 */
function parseLengthValue(raw: string): number | undefined {
  const s = raw.trim();
  const scanned = scanNumber(s, 0);
  if (scanned === null || !Number.isFinite(scanned.value)) return undefined;
  const rest = s.slice(scanned.end).trim();
  if (rest !== "" && rest.toLowerCase() !== "px") return undefined;
  return scanned.value;
}

/**
 * Geometry attribute: absent → the SVG initial value (fallback); present but
 * invalid → undefined = element error (the caller skips — SVG "shall not
 * render" rule). §14 DQ-2: a finite parsed number over the 1e300 cap rejects
 * the whole file HERE — the cap precedes every downstream validity check.
 */
function readNumberAttr(
  el: SvgXmlElement,
  name: string,
  fallback: number,
): number | undefined {
  const raw = el.getAttribute(name);
  if (raw === null) return fallback;
  const value = parseLengthValue(raw);
  if (value !== undefined) rejectHugeMagnitude(name, value);
  return value;
}

// ---------------------------------------------------------------------------
// transform lists (§4.2 — every standard syntax, composed left-to-right)
// ---------------------------------------------------------------------------

/**
 * Parse a transform attribute into one Matrix6. Lists compose left-to-right:
 * for "A B", `mul(acc, B)` keeps the geometry.ts convention (mul(a, b)
 * applies b FIRST — the innermost transform touches the coordinates first).
 *
 * Returns null on ANY malformed input (unknown function — names are
 * case-sensitive per spec; wrong arity; non-finite argument; unterminated
 * list; trailing junk) — the caller then skips the element (SVG error rule:
 * an invalid transform means the element shall not render). An empty or
 * whitespace-only list is valid and yields the identity.
 *
 * Arity rules (SVG grammar): translate 1–2 (ty defaults 0), scale 1–2
 * (sy defaults sx), rotate 1–3 (center defaults 0,0), skewX/skewY exactly 1,
 * matrix exactly 6. Arguments are comma-wsp separated.
 */
function parseTransformList(source: string): Matrix6 | null {
  let acc: Matrix6 = IDENTITY_MATRIX;
  let i = 0;
  for (;;) {
    i = skipSeparators(source, i);
    if (i >= source.length) return acc;

    // function name (case-sensitive)
    let j = i;
    while (j < source.length && isLetter(source.charAt(j))) j += 1;
    if (j === i) return null;
    const name = source.slice(i, j);
    i = skipSeparators(source, j);
    if (source.charAt(i) !== "(") return null;
    i += 1;

    // arguments
    const args: number[] = [];
    for (;;) {
      i = skipSeparators(source, i);
      if (i >= source.length) return null; // unterminated
      if (source.charAt(i) === ")") {
        i += 1;
        break;
      }
      const scanned = scanNumber(source, i);
      if (scanned === null || !Number.isFinite(scanned.value)) return null;
      args.push(scanned.value);
      i = scanned.end;
    }

    const fn = buildTransformFunction(name, args);
    if (fn === null) return null;
    acc = mul(acc, fn);
  }
}

/** One transform function + its arguments → its matrix; null = arity/name error. */
function buildTransformFunction(
  name: string,
  args: readonly number[],
): Matrix6 | null {
  switch (name) {
    case "translate": {
      if (args.length < 1 || args.length > 2) return null;
      const [tx, ty] = args;
      if (tx === undefined) return null;
      return translateMatrix(tx, ty ?? 0);
    }
    case "scale": {
      if (args.length < 1 || args.length > 2) return null;
      const [sx, sy] = args;
      if (sx === undefined) return null;
      return scaleMatrix(sx, sy ?? sx);
    }
    case "rotate": {
      if (args.length < 1 || args.length > 3) return null;
      const [deg, cx, cy] = args;
      if (deg === undefined) return null;
      if (cx === undefined) return rotateDeg(deg);
      return rotationAround(cx, cy ?? 0, deg);
    }
    case "skewX": {
      if (args.length !== 1) return null;
      const [deg] = args;
      if (deg === undefined) return null;
      return skewXDeg(deg);
    }
    case "skewY": {
      if (args.length !== 1) return null;
      const [deg] = args;
      if (deg === undefined) return null;
      return skewYDeg(deg);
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
      return null; // unknown function name (case-sensitive per SVG spec)
  }
}

// ---------------------------------------------------------------------------
// points (§4.2 — tolerant of whitespace/comma separation)
// ---------------------------------------------------------------------------

/**
 * `points` attribute → coordinate pairs. null = malformed (fewer than 2
 * numbers, odd count, garbage token, non-finite value) → the caller skips.
 * A single pair is legal (degenerate per spec — renders nothing).
 *
 * §14 DQ-2: the cap fires INSIDE the scanner — a finite token over 1e300
 * rejects the file before the count/validity checks below; non-finite tokens
 * ("1e999") keep their malformed/skip verdict (the finiteness gate).
 */
function parsePointsValue(
  name: string,
  raw: string,
): readonly (readonly [number, number])[] | null {
  const nums: number[] = [];
  let i = 0;
  for (;;) {
    i = skipSeparators(raw, i);
    if (i >= raw.length) break;
    const scanned = scanNumber(raw, i);
    if (scanned === null || !Number.isFinite(scanned.value)) return null;
    rejectHugeMagnitude(name, scanned.value);
    nums.push(scanned.value);
    i = scanned.end;
  }
  if (nums.length < 2 || nums.length % 2 === 1) return null;
  const pairs: (readonly [number, number])[] = [];
  for (let k = 0; k + 1 < nums.length; k += 2) {
    const x = nums[k];
    const y = nums[k + 1];
    if (x === undefined || y === undefined) return null; // unreachable (length guard) — type-honest
    pairs.push([x, y]);
  }
  return pairs;
}

// ---------------------------------------------------------------------------
// Style import (§2.1.6 — five properties; §4.2 — attributes + inline style)
// ---------------------------------------------------------------------------

/** What one element declares about its paint (valid declarations only). */
interface StyleRead {
  /**
   * Cascade-resolved patch: presentation attributes first, then the style
   * attribute declarations (the style attribute outranks presentation
   * attributes — CSS cascade); later declarations of the same property win.
   */
  readonly patch: Partial<Style>;
  /** fill-rule declared on this element (attribute or inline); undefined = not declared. */
  readonly fillRule: FillRule | undefined;
  /** A clip-path/mask reference (a value other than "none") — element skips (§4.2). */
  readonly hasClipOrMaskRef: boolean;
}

/** Inline `style` attribute → declarations (lenient: "!"-flags stripped, junk skipped). */
function parseInlineStyle(
  raw: string | null,
): { prop: string; value: string }[] {
  if (raw === null) return [];
  const decls: { prop: string; value: string }[] = [];
  for (const part of raw.split(";")) {
    const decl = part.trim();
    if (decl === "") continue;
    const colon = decl.indexOf(":");
    if (colon < 0) continue;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    let value = decl.slice(colon + 1).trim();
    if (value.toLowerCase().endsWith("!important")) {
      // The style attribute already outranks presentation attributes, so the
      // flag cannot change the outcome here — strip it and use the value.
      value = value.slice(0, -"!important".length).trim();
    }
    if (prop === "" || value === "") continue;
    decls.push({ prop, value });
  }
  return decls;
}

/**
 * Presentation attributes + inline declarations, read in cascade order.
 *
 * §14 DQ-1/DQ-2 read points: the RAW (pre-trim) decoded fill/stroke paint
 * values and the WHOLE style-attribute value are control-whitespace-scanned
 * here — for EVERY walked element (root included), BEFORE the caller's
 * clip/mask + transform skip decisions, so a clip-skipped element's taint
 * still rejects. stroke-width parses through the capped length grammar (the
 * cap precedes the ≥ 0 rule — a huge negative stroke-width rejects too). The
 * other presentation attributes are outside both reject surfaces (§14 limits:
 * numeric surfaces tokenize \t/\n/\r as ordinary whitespace and the model
 * holds no strings from them; opacities are clamped and cap-excluded).
 */
function readElementStyle(el: SvgXmlElement): StyleRead {
  // §14 DQ-1: raw, pre-trim — the style attribute WHOLE (prop taint like
  // "fil\tl" and trimmable value taint like "red\t" both live in the raw
  // value; a per-declaration post-trim scan would miss them).
  rejectSmuggledControlWs("fill", el.getAttribute("fill"));
  rejectSmuggledControlWs("stroke", el.getAttribute("stroke"));
  rejectSmuggledControlWs("style", el.getAttribute("style"));

  const sources: { prop: string; value: string }[] = [];
  for (const prop of [
    "fill",
    "stroke",
    "stroke-width",
    "fill-opacity",
    "stroke-opacity",
    "fill-rule",
    "clip-path",
    "mask",
  ]) {
    const value = el.getAttribute(prop);
    if (value !== null) sources.push({ prop, value });
  }
  sources.push(...parseInlineStyle(el.getAttribute("style")));

  const patch: Partial<Style> = {};
  let fillRule: FillRule | undefined;
  let hasClipOrMaskRef = false;

  for (const { prop, value } of sources) {
    switch (prop) {
      case "fill":
      case "stroke": {
        const v = value.trim();
        if (v === "") break; // invalid declaration — CSS semantics: ignored, fall through
        const paint = v.toLowerCase() === "none" ? null : v;
        if (prop === "fill") patch.fill = paint;
        else patch.stroke = paint;
        break;
      }
      case "stroke-width": {
        const n = parseLengthValue(value);
        // §14 DQ-2: the cap check precedes the ≥ 0 rule — a huge finite
        // stroke-width rejects the file (negative too).
        if (n !== undefined) rejectHugeMagnitude("stroke-width", n);
        // negative stroke-width: spec error → declaration ignored (falls through)
        if (n !== undefined && n >= 0) patch.strokeWidth = n;
        break;
      }
      case "fill-opacity":
      case "stroke-opacity": {
        const n = parseLengthValue(value);
        if (n === undefined) break;
        const clamped = Math.min(1, Math.max(0, n)); // spec clamps out-of-range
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
        // Anything else (display, visibility, opacity, color, …) is outside
        // the import subset — ignored (recorded; the model has no field).
        break;
    }
  }
  return { patch, fillRule, hasClipOrMaskRef };
}

/** Apply a declared patch over the inherited style (immutable). */
function applyStylePatch(base: Style, patch: Partial<Style>): Style {
  return {
    fill: patch.fill !== undefined ? patch.fill : base.fill,
    stroke: patch.stroke !== undefined ? patch.stroke : base.stroke,
    strokeWidth: patch.strokeWidth ?? base.strokeWidth,
    fillOpacity: patch.fillOpacity ?? base.fillOpacity,
    strokeOpacity: patch.strokeOpacity ?? base.strokeOpacity,
  };
}

// ---------------------------------------------------------------------------
// Canvas size (§4.2 — viewBox wins; attribute fallback; 800×600 default)
// ---------------------------------------------------------------------------

/**
 * Root width/height attribute: unitless|px, finite, ≥ 0. §14 DQ-2: the cap
 * check precedes the ≥ 0 rule — a huge negative size ("-1e305") rejects the
 * file instead of falling back.
 */
function parseSizeAttribute(
  name: string,
  raw: string | null,
): number | undefined {
  if (raw === null) return undefined;
  const n = parseLengthValue(raw);
  if (n !== undefined) rejectHugeMagnitude(name, n);
  if (n === undefined || n < 0) return undefined;
  return n;
}

/**
 * Exactly `expected` comma-wsp-separated finite numbers, or null. §14 DQ-2:
 * the cap fires inside the scanner — a finite token over 1e300 rejects before
 * the count check; non-finite tokens keep their invalid verdict.
 */
function parseNumberList(
  name: string,
  raw: string,
  expected: number,
): readonly number[] | null {
  const nums: number[] = [];
  let i = 0;
  for (;;) {
    i = skipSeparators(raw, i);
    if (i >= raw.length) break;
    const scanned = scanNumber(raw, i);
    if (scanned === null || !Number.isFinite(scanned.value)) return null;
    rejectHugeMagnitude(name, scanned.value);
    nums.push(scanned.value);
    i = scanned.end;
  }
  return nums.length === expected ? nums : null;
}

/**
 * Canvas = viewBox w/h when present and positive (the user-space extent —
 * min-x/min-y are deliberately NOT applied: no translate-on-import, shapes
 * keep their user coordinates); else the width/height attributes per
 * dimension (unitless|px, finite, ≥ 0); else the §4.2 default. Import does
 * NOT clamp to the 16–8192 UI bounds (§5.2) — the canvas-size setting is
 * where clamping lives (reducer + S8 fields).
 *
 * §14 DQ-2: the cap reads width/height UNCONDITIONALLY — even when a valid
 * viewBox wins and the attributes would be ignored, a huge finite number
 * still rejects the file (the oracle's law reads every canvas attribute).
 */
function resolveCanvas(root: SvgXmlElement): { width: number; height: number } {
  const attrWidth = parseSizeAttribute("width", root.getAttribute("width"));
  const attrHeight = parseSizeAttribute("height", root.getAttribute("height"));
  const viewBox = root.getAttribute("viewBox");
  if (viewBox !== null) {
    const nums = parseNumberList("viewBox", viewBox, 4);
    if (nums !== null) {
      const [, , vw, vh] = nums;
      if (vw !== undefined && vh !== undefined && vw > 0 && vh > 0) {
        return { width: vw, height: vh };
      }
    }
  }
  return {
    width: attrWidth ?? DEFAULT_CANVAS_WIDTH,
    height: attrHeight ?? DEFAULT_CANVAS_HEIGHT,
  };
}

// ---------------------------------------------------------------------------
// The tree walk — flattening (§2.1.8) + counted skips (§4.2)
// ---------------------------------------------------------------------------

interface WalkContext {
  readonly shapes: Shape[];
  readonly nextId: () => string;
  readonly skipped: Record<string, number>;
}

function recordSkip(ctx: WalkContext, tag: string): void {
  ctx.skipped[tag] = (ctx.skipped[tag] ?? 0) + 1;
}

/**
 * One supported primitive → a Shape, or null when the element must be
 * skipped (§4.2): required attribute absent (d/points), malformed value
 * (d/points/geometry), or spec-error geometry (negative extent/radius).
 * Absent OPTIONAL geometry attributes take the SVG initial value 0.
 * `nextId` is called exactly once per SUCCESSFUL shape (no burned ids).
 *
 * §14: this is the buildShape-reach read point for DQ-1 (d/points scanned
 * raw at read) and DQ-2 (geometry through the capped length grammar, points
 * through the capped scanner) — elements skipped before here (clip/mask,
 * malformed transform) are never read, so taint there is invisible.
 */
function buildShape(
  tag: string,
  el: SvgXmlElement,
  transform: Matrix6,
  style: Style,
  fillRule: FillRule,
  nextId: () => string,
): Shape | null {
  switch (tag) {
    case "rect": {
      const x = readNumberAttr(el, "x", 0);
      const y = readNumberAttr(el, "y", 0);
      const width = readNumberAttr(el, "width", 0);
      const height = readNumberAttr(el, "height", 0);
      if (
        x === undefined ||
        y === undefined ||
        width === undefined ||
        height === undefined ||
        width < 0 ||
        height < 0
      ) {
        return null; // spec: negative extent → element shall not render
      }
      return {
        id: nextId(),
        kind: "rect",
        x,
        y,
        width,
        height,
        style,
        transform,
      };
    }
    case "circle": {
      const cx = readNumberAttr(el, "cx", 0);
      const cy = readNumberAttr(el, "cy", 0);
      const r = readNumberAttr(el, "r", 0);
      if (cx === undefined || cy === undefined || r === undefined || r < 0) {
        return null;
      }
      // circle → ellipse normalization (§4.2): rx = ry = r.
      return {
        id: nextId(),
        kind: "ellipse",
        cx,
        cy,
        rx: r,
        ry: r,
        style,
        transform,
      };
    }
    case "ellipse": {
      const cx = readNumberAttr(el, "cx", 0);
      const cy = readNumberAttr(el, "cy", 0);
      const rx = readNumberAttr(el, "rx", 0);
      const ry = readNumberAttr(el, "ry", 0);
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
      return { id: nextId(), kind: "ellipse", cx, cy, rx, ry, style, transform };
    }
    case "line": {
      const x1 = readNumberAttr(el, "x1", 0);
      const y1 = readNumberAttr(el, "y1", 0);
      const x2 = readNumberAttr(el, "x2", 0);
      const y2 = readNumberAttr(el, "y2", 0);
      if (
        x1 === undefined ||
        y1 === undefined ||
        x2 === undefined ||
        y2 === undefined
      ) {
        return null;
      }
      return { id: nextId(), kind: "line", x1, y1, x2, y2, style, transform };
    }
    case "path": {
      const d = el.getAttribute("d");
      if (d === null) return null; // required — absent → shall not render
      // §14 DQ-1: d is stored VERBATIM (§2.1.8) — a smuggled control char
      // there is exactly the byte-identity break on re-export, so the RAW
      // value rejects at read (before path validation). d is EXCLUDED from
      // DQ-2 (§14.2-2: verbatim, never flows through fmt — no magnitude path).
      rejectSmuggledControlWs("d", d);
      try {
        // Validation ONLY — the verbatim `d` is the source of truth (§2.1.8);
        // the command list is a derived cache nothing here consumes.
        parsePath(d);
      } catch (err) {
        if (err instanceof PathParseError) return null;
        throw err; // unexpected — the entry point's catch-all converts it
      }
      return { id: nextId(), kind: "path", d, fillRule, style, transform };
    }
    case "polygon":
    case "polyline": {
      const raw = el.getAttribute("points");
      if (raw === null) return null;
      // §14 DQ-1: the RAW points value rejects at read — the tokenizer
      // treats control chars as separators, so the taint would otherwise
      // vanish into valid geometry.
      rejectSmuggledControlWs("points", raw);
      const points = parsePointsValue("points", raw);
      if (points === null) return null;
      if (tag === "polygon") {
        return { id: nextId(), kind: "polygon", points, style, transform };
      }
      return { id: nextId(), kind: "polyline", points, style, transform };
    }
    default:
      return null; // unreachable — walkChildren dispatches only supported tags
  }
}

/**
 * Flatten one tree level: groups (and <a> passthroughs) compose their
 * transform and inherit their style/fill-rule into descendants; supported
 * primitives become shapes; EVERYTHING else is counted as skipped — the
 * toast stays honest about what was not imported (§4.2).
 *
 * Composition order: a child's own transform touches its coordinates FIRST,
 * then every ancestor's — world = mul(cumAncestor, own), accumulated by
 * mul(acc, fn) left-to-right through the transform lists (§4.2).
 *
 * §14 DQ-1/DQ-2: readElementStyle runs BEFORE the clip/mask + transform skip
 * decisions below — the style surfaces are read (and reject) for EVERY walked
 * element, skipped or not; a skipped element's SUBTREE is never walked, so
 * taint there is invisible (the oracle's scope pin).
 */
function walkChildren(
  parent: SvgXmlElement,
  cumTransform: Matrix6,
  cumStyle: Style,
  cumFillRule: FillRule,
  ctx: WalkContext,
): void {
  const kids = parent.children;
  for (let i = 0; i < kids.length; i += 1) {
    const el = kids[i];
    if (el === undefined) continue; // unreachable while i < length — type-honest
    const tag = el.tagName;

    const styleRead = readElementStyle(el);
    // clip-path/mask references need rendering support v1 does not have —
    // importing the shape unclipped would lie about its appearance (§4.2).
    if (styleRead.hasClipOrMaskRef) {
      recordSkip(ctx, tag);
      continue;
    }

    const transformAttr = el.getAttribute("transform");
    const ownTransform =
      transformAttr === null
        ? IDENTITY_MATRIX
        : parseTransformList(transformAttr);
    if (ownTransform === null) {
      recordSkip(ctx, tag); // invalid transform → element shall not render
      continue;
    }
    const worldTransform = mul(cumTransform, ownTransform);

    const style = applyStylePatch(cumStyle, styleRead.patch);
    const fillRule = styleRead.fillRule ?? cumFillRule;

    switch (tag) {
      case "g":
      case "a": {
        // Flatten (§2.1.8): the group's transform composes into descendants;
        // style + fill-rule inherit the way SVG renders them. A group with an
        // invalid transform already skipped its whole subtree above (its
        // children do not render — counting them would inflate the toast).
        walkChildren(el, worldTransform, style, fillRule, ctx);
        break;
      }
      case "rect":
      case "circle":
      case "ellipse":
      case "line":
      case "path":
      case "polygon":
      case "polyline": {
        const shape = buildShape(
          tag,
          el,
          worldTransform,
          style,
          fillRule,
          ctx.nextId,
        );
        if (shape === null) recordSkip(ctx, tag);
        else ctx.shapes.push(shape);
        break;
      }
      default:
        // text / image / use / defs / foreignObject / nested svg / title /
        // metadata / … — every unimported element is counted (§4.2).
        recordSkip(ctx, tag);
        break;
    }
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

/**
 * Import an SVG file's text into an EditorDocument (§4.2) — FULL fidelity for
 * the supported subset, honest counted skips for the rest.
 *
 * The ONLY error that escapes is SvgParseError (module header — full
 * contract, including the §14 DQ-1/DQ-2 fatal boundary rejects: smuggled
 * control whitespace and finite magnitudes over the 1e300 cap). The document
 * is returned only on success; on any failure the caller's document is
 * untouched (§4.2: error toast, nothing imported).
 *
 * @param text    the file's raw text
 * @param options the injected DOMParser constructor (§4.2 — the browser
 *                passes `window.DOMParser`; tests pass jsdom's)
 */
export function parseSvgDocument(
  text: string,
  options: SvgParseOptions,
): SvgParseResult {
  if (typeof text !== "string" || text.trim() === "") {
    throw new SvgParseError("empty SVG input");
  }
  const parserCtor = options?.DOMParser;
  if (typeof parserCtor !== "function") {
    throw new SvgParseError("parseSvgDocument requires an injected DOMParser");
  }
  try {
    const parsed = new parserCtor().parseFromString(text, "application/xml");
    const root = parsed?.documentElement ?? null;
    if (root === null || root.tagName !== "svg") {
      // Covers every failure flavor: parsererror documents (jsdom AND
      // browsers report XML well-formedness failures this way), non-SVG
      // roots (html-wrapped files), nulls.
      throw new SvgParseError("input is not a well-formed SVG document");
    }

    const ctx: WalkContext = {
      shapes: [],
      nextId: createShapeIdFactory(),
      skipped: {},
    };
    // The root <svg> seeds style inheritance (its own paint declarations
    // apply to descendants, as SVG renders them); its transform/clip/mask
    // are NOT shape-level concerns and are ignored (recorded).
    const rootStyleRead = readElementStyle(root);
    walkChildren(
      root,
      IDENTITY_MATRIX,
      applyStylePatch(createDefaultStyle(), rootStyleRead.patch),
      rootStyleRead.fillRule ?? "nonzero",
      ctx,
    );

    if (ctx.shapes.length === 0) {
      throw new SvgParseError("no supported shapes found in SVG document");
    }

    const kinds = ctx.skipped;
    let count = 0;
    for (const tag of Object.keys(kinds)) {
      count += kinds[tag] ?? 0;
    }
    return {
      document: { canvas: resolveCanvas(root), shapes: ctx.shapes },
      skipped: { count, kinds },
    };
  } catch (err) {
    if (err instanceof SvgParseError) throw err;
    // No raw exception ever leaks (§4.2 error contract): even unexpected
    // internal failures (stack overflow on absurd nesting, a hostile DOM
    // implementation) surface as the typed error the UI toasts from.
    throw new SvgParseError(
      `failed to import SVG document: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}