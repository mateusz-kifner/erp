// Path `d` parsing + flattening + fill containment (step 6.8, stage S2;
// design: docs/svg-editor-plan.md §2.1.8 + §7-S2).
//
// THE V1 BOUNDARY (§2.1.8 — read before changing anything here): the raw `d`
// string on a PathShape is the SOURCE OF TRUTH and is never normalized.
// The commands produced here are a DERIVED, geometric view used for bbox,
// hit-testing and snapping only — true node/vertex editing is DEFERRED with
// this parse seam as its named foundation. Full-fidelity (lexical) parsing +
// `d`-verbatim round-trip serialization is S4's job, not this module's.
//
// Layering: this module depends on model.ts TYPES only, plus a TYPE-ONLY
// import of WorldBox from geometry.ts — it stays a runtime leaf so that
// geometry.ts can import it without a runtime import cycle. Pure TS: no
// React, no DOM, no SVG.js, zero runtime deps.
//
// Recorded parse decisions (S2, operator asleep — best judgment, undoable):
//   - Commands come out ABSOLUTE-NORMALIZED and semantically resolved:
//     H/V fold into lineTo, S/T resolve their reflected control points at
//     parse time, relative args are accumulated into absolute ones. The
//     lexical form lives in the verbatim `d`; the geometry view loses
//     nothing (every command maps to the identical curve).
//   - Implicit lineto after M/m follows the SVG spec (extra coordinate
//     pairs after a moveto become lineTo); a leading relative `m` is
//     treated as absolute per the SVG 2 spec.
//   - A path starting with a non-moveto drawing command is accepted (the
//     browser behavior: the implicit start point is (0,0)) — be liberal
//     in what we accept.
//   - Arc flags parse as single 0/1 digits (SVG spec: no separator
//     needed); negative rx/ry is a spec error → PathParseError; rx=0 or
//     ry=0 is legal and flattens to a straight line (spec).
//   - Arc endpoints use the spec's endpoint→center parameterization
//     (SVG 1.1 §F.6.5); arcs convert to ≤90° cubic Béziers, then flatten
//     adaptively like every other curve.
//   - Numbers tokenize LENIENTLY (".5", "5.", "1e2", consecutive decimal
//     points are accepted as consecutive numbers rather than rejected).

import type { PathShape } from "./model";
import type { WorldBox } from "./geometry";

// ---------------------------------------------------------------------------
// Parse errors (§4.2 — typed, so the S4 parser can skip the element)
// ---------------------------------------------------------------------------

/** Typed error for a malformed `d` string. `position` indexes into `d`. */
export class PathParseError extends Error {
  /** 0-based index into the `d` string where parsing failed. */
  readonly position: number;

  constructor(message: string, position: number) {
    super(`${message} (at d[${position}])`);
    this.name = "PathParseError";
    this.position = position;
  }
}

// ---------------------------------------------------------------------------
// The command union — absolute-normalized, semantically resolved
// ---------------------------------------------------------------------------

export type PathCommand =
  | { type: "moveTo"; x: number; y: number }
  | { type: "lineTo"; x: number; y: number }
  | {
      type: "curveTo";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      x: number;
      y: number;
    }
  | { type: "quadTo"; x1: number; y1: number; x: number; y: number }
  | {
      type: "arcTo";
      rx: number;
      ry: number;
      xAxisRotation: number;
      largeArcFlag: 0 | 1;
      sweepFlag: 0 | 1;
      x: number;
      y: number;
    }
  | { type: "closePath" };

// ---------------------------------------------------------------------------
// Tokenizer primitives (pure string scanning — no stateful regexes)
// ---------------------------------------------------------------------------

const WS = new Set([" ", "\t", "\n", "\r", "\f"]);

/** SVG number grammar, lenient: [+-]?( digits[.]digits? | . digits)([eE][+-]?digits)? */
const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

const COMMAND_LETTERS = /[MmLlHhVvCcSsQqTtAaZz]/;

/** Skip whitespace and commas; return the next index. */
function skipSeparators(s: string, i: number): number {
  let j = i;
  while (j < s.length) {
    const ch = s.charAt(j);
    if (WS.has(ch) || ch === ",") j += 1;
    else break;
  }
  return j;
}

/** True when a number can start at/after index `j` (after separators). */
function hasNumberAhead(s: string, j: number): boolean {
  const k = skipSeparators(s, j);
  if (k >= s.length) return false;
  const ch = s.charAt(k);
  return (
    ch === "+" || ch === "-" || ch === "." || (ch >= "0" && ch <= "9")
  );
}

/** Parse one number at `i`; throws PathParseError when none is present. */
function readNumber(
  s: string,
  i: number,
): { value: number; next: number } {
  const j = skipSeparators(s, i);
  if (j >= s.length) {
    throw new PathParseError("unexpected end of d — expected a number", j);
  }
  const match = NUMBER_RE.exec(s.slice(j));
  if (match === null) {
    throw new PathParseError(
      `expected a number at d[${j}] (found ${JSON.stringify(s.charAt(j))})`,
      j,
    );
  }
  const value = Number(match[0]);
  if (!Number.isFinite(value)) {
    throw new PathParseError(`non-finite number ${match[0]} in d`, j);
  }
  return { value, next: j + match[0].length };
}

/** Parse one arc flag (a single 0/1 digit; no separator required per spec). */
function readFlag(s: string, i: number): { value: 0 | 1; next: number } {
  const j = skipSeparators(s, i);
  const ch = s.charAt(j);
  if (ch !== "0" && ch !== "1") {
    throw new PathParseError(`expected an arc flag (0 or 1) at d[${j}]`, j);
  }
  return { value: ch === "0" ? 0 : 1, next: j + 1 };
}

// ---------------------------------------------------------------------------
// parsePath — the §2.1.8 parse seam
// ---------------------------------------------------------------------------

/**
 * Parse a path `d` string into absolute-normalized commands. Throws
 * PathParseError on any malformed input (unknown letter, truncated
 * arguments, invalid arc flag, negative arc radius, non-finite number).
 * An all-whitespace `d` is legal and yields an empty command list.
 */
export function parsePath(d: string): readonly PathCommand[] {
  const commands: PathCommand[] = [];
  // Running state: current point (absolute), subpath start, and the
  // previous command's control points for S/T reflection.
  let x = 0;
  let y = 0;
  let subpathStartX = 0;
  let subpathStartY = 0;
  let prevLetter: string | null = null;
  let cubicC2: readonly [number, number] | null = null;
  let quadC: readonly [number, number] | null = null;
  // True once any command has run — the SVG 2 "leading relative m is
  // absolute" rule applies ONLY to the path's first command (a later `m`
  // is relative to the current point, e.g. after Z).
  let started = false;

  let i = 0;
  const n = d.length;

  while (i < n) {
    i = skipSeparators(d, i);
    if (i >= n) break;

    const ch = d.charAt(i);

    // --- closePath (Z/z): no arguments; the current point returns to the
    // subpath start (a subsequent relative command measures from there).
    if (ch === "Z" || ch === "z") {
      commands.push({ type: "closePath" });
      x = subpathStartX;
      y = subpathStartY;
      prevLetter = "Z";
      cubicC2 = null;
      quadC = null;
      i += 1;
      continue;
    }

    if (!COMMAND_LETTERS.test(ch)) {
      throw new PathParseError(
        `expected a path command letter at d[${i}] (found ${JSON.stringify(ch)})`,
        i,
      );
    }
    const letter = ch;
    const absolute = letter === letter.toUpperCase();
    // Capture the leading-m rule BEFORE marking the path started.
    const leadingMove = letter === "m" && !started;
    started = true;
    i += 1;

    // --- moveto (M/m): the first pair moves (a LEADING relative m is
    // absolute per SVG 2); further pairs are implicit linetos.
    if (letter === "M" || letter === "m") {
      let first = true;
      for (;;) {
        const px = readNumber(d, i);
        const py = readNumber(d, px.next);
        i = py.next;
        const useAbs = absolute || (first && leadingMove);
        const ax = useAbs ? px.value : x + px.value;
        const ay = useAbs ? py.value : y + py.value;
        if (first) {
          commands.push({ type: "moveTo", x: ax, y: ay });
          subpathStartX = ax;
          subpathStartY = ay;
          first = false;
        } else {
          commands.push({ type: "lineTo", x: ax, y: ay });
        }
        x = ax;
        y = ay;
        if (!hasNumberAhead(d, i)) break;
      }
      prevLetter = letter;
      cubicC2 = null;
      quadC = null;
      continue;
    }

    // --- lineto (L/l) with implicit repetitions.
    if (letter === "L" || letter === "l") {
      for (;;) {
        const px = readNumber(d, i);
        const py = readNumber(d, px.next);
        i = py.next;
        const ax = absolute ? px.value : x + px.value;
        const ay = absolute ? py.value : y + py.value;
        commands.push({ type: "lineTo", x: ax, y: ay });
        x = ax;
        y = ay;
        if (!hasNumberAhead(d, i)) break;
      }
      prevLetter = letter;
      cubicC2 = null;
      quadC = null;
      continue;
    }

    // --- horizontal/vertical lineto (H/h, V/v): fold into lineTo.
    if (letter === "H" || letter === "h" || letter === "V" || letter === "v") {
      const isH = letter === "H" || letter === "h";
      for (;;) {
        const p = readNumber(d, i);
        i = p.next;
        const ax = isH ? (absolute ? p.value : x + p.value) : x;
        const ay = isH ? y : (absolute ? p.value : y + p.value);
        commands.push({ type: "lineTo", x: ax, y: ay });
        x = ax;
        y = ay;
        if (!hasNumberAhead(d, i)) break;
      }
      prevLetter = letter;
      cubicC2 = null;
      quadC = null;
      continue;
    }

    // --- cubic Bézier (C/c) with implicit repetitions: x1 y1 x2 y2 x y.
    if (letter === "C" || letter === "c") {
      for (;;) {
        const p1 = readNumber(d, i);
        const p2 = readNumber(d, p1.next);
        const p3 = readNumber(d, p2.next);
        const p4 = readNumber(d, p3.next);
        const p5 = readNumber(d, p4.next);
        const p6 = readNumber(d, p5.next);
        i = p6.next;
        const ax1 = absolute ? p1.value : x + p1.value;
        const ay1 = absolute ? p2.value : y + p2.value;
        const ax2 = absolute ? p3.value : x + p3.value;
        const ay2 = absolute ? p4.value : y + p4.value;
        const ax = absolute ? p5.value : x + p5.value;
        const ay = absolute ? p6.value : y + p6.value;
        commands.push({
          type: "curveTo",
          x1: ax1,
          y1: ay1,
          x2: ax2,
          y2: ay2,
          x: ax,
          y: ay,
        });
        x = ax;
        y = ay;
        cubicC2 = [ax2, ay2];
        quadC = null;
        if (!hasNumberAhead(d, i)) break;
      }
      prevLetter = letter;
      continue;
    }

    // --- smooth cubic (S/s): first control = reflection of the previous
    // curve's 2nd control about the current point; identity when the
    // previous command was not C/c/S/s (SVG spec).
    if (letter === "S" || letter === "s") {
      for (;;) {
        const p2 = readNumber(d, i);
        const p3 = readNumber(d, p2.next);
        const p4 = readNumber(d, p3.next);
        const p5 = readNumber(d, p4.next);
        i = p5.next;
        // Snapshot the captured state before deriving (same inference
        // hygiene as the T block below).
        const prevCubic: readonly [number, number] | null = cubicC2;
        const reflect: boolean =
          prevLetter !== null && "CcSs".includes(prevLetter);
        const rx: number = reflect && prevCubic !== null ? 2 * x - prevCubic[0] : x;
        const ry: number = reflect && prevCubic !== null ? 2 * y - prevCubic[1] : y;
        const ax2 = absolute ? p2.value : x + p2.value;
        const ay2 = absolute ? p3.value : y + p3.value;
        const ax = absolute ? p4.value : x + p4.value;
        const ay = absolute ? p5.value : y + p5.value;
        commands.push({
          type: "curveTo",
          x1: rx,
          y1: ry,
          x2: ax2,
          y2: ay2,
          x: ax,
          y: ay,
        });
        x = ax;
        y = ay;
        cubicC2 = [ax2, ay2];
        quadC = null;
        if (!hasNumberAhead(d, i)) break;
      }
      prevLetter = letter;
      continue;
    }

    // --- quadratic Bézier (Q/q) with implicit repetitions.
    if (letter === "Q" || letter === "q") {
      for (;;) {
        const p1 = readNumber(d, i);
        const p2 = readNumber(d, p1.next);
        const p3 = readNumber(d, p2.next);
        const p4 = readNumber(d, p3.next);
        i = p4.next;
        const ax1 = absolute ? p1.value : x + p1.value;
        const ay1 = absolute ? p2.value : y + p2.value;
        const ax = absolute ? p3.value : x + p3.value;
        const ay = absolute ? p4.value : y + p4.value;
        commands.push({ type: "quadTo", x1: ax1, y1: ay1, x: ax, y: ay });
        x = ax;
        y = ay;
        quadC = [ax1, ay1];
        cubicC2 = null;
        if (!hasNumberAhead(d, i)) break;
      }
      prevLetter = letter;
      continue;
    }

    // --- smooth quadratic (T/t): control = reflection of the previous
    // quad's control about the current point; identity when the previous
    // command was not Q/q/T/t (SVG spec).
    if (letter === "T" || letter === "t") {
      for (;;) {
        const p1 = readNumber(d, i);
        const p2 = readNumber(d, p1.next);
        i = p2.next;
        // Snapshot the captured state before deriving (breaks the
        // rx → quadC → [rx, ry] circular-inference chain; explicit
        // annotations keep the checker's captured-let flow analysis happy).
        const prevQuad: readonly [number, number] | null = quadC;
        const reflect: boolean =
          prevLetter !== null && "QqtT".includes(prevLetter);
        const rx: number = reflect && prevQuad !== null ? 2 * x - prevQuad[0] : x;
        const ry: number = reflect && prevQuad !== null ? 2 * y - prevQuad[1] : y;
        const ax = absolute ? p1.value : x + p1.value;
        const ay = absolute ? p2.value : y + p2.value;
        commands.push({ type: "quadTo", x1: rx, y1: ry, x: ax, y: ay });
        x = ax;
        y = ay;
        quadC = [rx, ry];
        cubicC2 = null;
        if (!hasNumberAhead(d, i)) break;
      }
      prevLetter = letter;
      continue;
    }

    // --- elliptical arc (A/a): rx ry x-axis-rotation large-arc sweep x y.
    if (letter === "A" || letter === "a") {
      for (;;) {
        const rx = readNumber(d, i);
        const ry = readNumber(d, rx.next);
        const rot = readNumber(d, ry.next);
        const laf = readFlag(d, rot.next);
        const sf = readFlag(d, laf.next);
        const px = readNumber(d, sf.next);
        const py = readNumber(d, px.next);
        i = py.next;
        if (rx.value < 0 || ry.value < 0) {
          throw new PathParseError(
            "negative arc radius in d (spec error)",
            rx.next,
          );
        }
        const ax = absolute ? px.value : x + px.value;
        const ay = absolute ? py.value : y + py.value;
        commands.push({
          type: "arcTo",
          rx: rx.value,
          ry: ry.value,
          xAxisRotation: rot.value,
          largeArcFlag: laf.value,
          sweepFlag: sf.value,
          x: ax,
          y: ay,
        });
        x = ax;
        y = ay;
        if (!hasNumberAhead(d, i)) break;
      }
      prevLetter = letter;
      cubicC2 = null;
      quadC = null;
    }
  }

  return commands;
}

// ---------------------------------------------------------------------------
// Flattening — adaptive subdivision to an epsilon (plan §2.1.8)
// ---------------------------------------------------------------------------

/** Default flattening epsilon in user units (plan: `epsPx = 0.25`). */
export const DEFAULT_FLATTEN_EPS = 0.25;

/** Runaway guard for adaptive subdivision (2^16 segments per curve max). */
const MAX_FLATTEN_DEPTH = 16;

type Pt = readonly [number, number];

function distPointToSegmentSq(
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
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  const ex = px - cx;
  const ey = py - cy;
  return ex * ex + ey * ey;
}

/**
 * Flatness test for a cubic: both control points within `eps` of the chord
 * (the line start→end). The subdivision criterion — simple, conservative,
 * and what makes the recursion terminate quickly on well-behaved curves.
 */
function cubicIsFlat(
  p0: Pt,
  p1: Pt,
  p2: Pt,
  p3: Pt,
  eps: number,
): boolean {
  const epsSq = eps * eps;
  if (
    distPointToSegmentSq(p1[0], p1[1], p0[0], p0[1], p3[0], p3[1]) > epsSq ||
    distPointToSegmentSq(p2[0], p2[1], p0[0], p0[1], p3[0], p3[1]) > epsSq
  ) {
    return false;
  }
  return true;
}

type Cubic = readonly [Pt, Pt, Pt, Pt];
type Quad = readonly [Pt, Pt, Pt];

/** de Casteljau split of a cubic at t = 0.5; returns the two halves. */
function splitCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt): readonly [Cubic, Cubic] {
  const m01: Pt = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
  const m12: Pt = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
  const m23: Pt = [(p2[0] + p3[0]) / 2, (p2[1] + p3[1]) / 2];
  const m012: Pt = [(m01[0] + m12[0]) / 2, (m01[1] + m12[1]) / 2];
  const m123: Pt = [(m12[0] + m23[0]) / 2, (m12[1] + m23[1]) / 2];
  const mid: Pt = [(m012[0] + m123[0]) / 2, (m012[1] + m123[1]) / 2];
  return [
    [p0, m01, m012, mid],
    [mid, m123, m23, p3],
  ];
}

function flattenCubic(
  p0: Pt,
  p1: Pt,
  p2: Pt,
  p3: Pt,
  eps: number,
  depth: number,
  out: Pt[],
): void {
  if (depth >= MAX_FLATTEN_DEPTH || cubicIsFlat(p0, p1, p2, p3, eps)) {
    out.push(p3);
    return;
  }
  const [left, right] = splitCubic(p0, p1, p2, p3);
  flattenCubic(...left, eps, depth + 1, out);
  flattenCubic(...right, eps, depth + 1, out);
}

/** Flatness test for a quadratic: control point within `eps` of the chord. */
function quadIsFlat(p0: Pt, p1: Pt, p2: Pt, eps: number): boolean {
  return (
    distPointToSegmentSq(p1[0], p1[1], p0[0], p0[1], p2[0], p2[1]) <=
    eps * eps
  );
}

/** de Casteljau split of a quadratic at t = 0.5. */
function splitQuad(p0: Pt, p1: Pt, p2: Pt): readonly [Quad, Quad] {
  const m01: Pt = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
  const m12: Pt = [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2];
  const mid: Pt = [(m01[0] + m12[0]) / 2, (m01[1] + m12[1]) / 2];
  return [
    [p0, m01, mid],
    [mid, m12, p2],
  ];
}

function flattenQuad(
  p0: Pt,
  p1: Pt,
  p2: Pt,
  eps: number,
  depth: number,
  out: Pt[],
): void {
  if (depth >= MAX_FLATTEN_DEPTH || quadIsFlat(p0, p1, p2, eps)) {
    out.push(p2);
    return;
  }
  const [left, right] = splitQuad(p0, p1, p2);
  flattenQuad(...left, eps, depth + 1, out);
  flattenQuad(...right, eps, depth + 1, out);
}

/**
 * Elliptical arc → cubic Béziers, per the SVG 1.1 spec F.6.5 (endpoint →
 * center parameterization) + F.6.6 (arc → cubic approximation). Each
 * resulting cubic spans ≤ 90°, so the adaptive flattener needs few levels.
 */
function arcToCubics(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  phiDeg: number,
  largeArc: 0 | 1,
  sweep: 0 | 1,
  x2: number,
  y2: number,
): { p: Pt; c1: Pt; c2: Pt }[] {
  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  // Step 1: (x1', y1') — the rotated midpoint difference.
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const x1p = cosPhi * dx + sinPhi * dy;
  const y1p = -sinPhi * dx + cosPhi * dy;

  // Step 2: correct out-of-range radii (spec: scale both by √Λ).
  let rx = rxIn;
  let ry = ryIn;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }

  // Step 3: center in the primed (rotated) frame.
  const num =
    rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const co =
    Math.sqrt(Math.max(0, num / den)) * (largeArc !== sweep ? 1 : -1);
  const cxp = (co * rx * y1p) / ry;
  const cyp = (co * -ry * x1p) / rx;

  // Step 4: center in the original frame.
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const cx = cosPhi * cxp - sinPhi * cyp + mx;
  const cy = sinPhi * cxp + cosPhi * cyp + my;

  // Step 5: start angle + sweep.
  const theta1 = Math.atan2((y1p - cyp) / ry, (x1p - cxp) / rx);
  let dTheta = Math.atan2(
    (-y1p - cyp) / ry,
    (-x1p - cxp) / rx,
  ) - theta1;
  // Normalize per the sweep flag (spec F.6.6).
  dTheta %= 2 * Math.PI;
  if (sweep === 0 && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweep === 1 && dTheta < 0) dTheta += 2 * Math.PI;

  // Step 6: split into ≤90° segments; each becomes one cubic with the
  // classic α = 4/3·tan(Δ/4) handle construction.
  const segments = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segments;
  const cubics: { p: Pt; c1: Pt; c2: Pt }[] = [];

  const pointOnEllipse = (theta: number): Pt => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    return [
      cx + cosPhi * rx * cosT - sinPhi * ry * sinT,
      cy + sinPhi * rx * cosT + cosPhi * ry * sinT,
    ];
  };
  const tangentOnEllipse = (theta: number): Pt => {
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    return [
      -cosPhi * rx * sinT - sinPhi * ry * cosT,
      -sinPhi * rx * sinT + cosPhi * ry * cosT,
    ];
  };

  for (let s = 0; s < segments; s += 1) {
    const t0 = theta1 + s * delta;
    const t1 = theta1 + (s + 1) * delta;
    const p0 = pointOnEllipse(t0);
    const p1 = pointOnEllipse(t1);
    const tan0 = tangentOnEllipse(t0);
    const tan1 = tangentOnEllipse(t1);
    const alpha = (4 / 3) * Math.tan(delta / 4);
    cubics.push({
      p: p1,
      c1: [p0[0] + alpha * tan0[0], p0[1] + alpha * tan0[1]],
      c2: [p1[0] - alpha * tan1[0], p1[1] - alpha * tan1[1]],
    });
  }
  return cubics;
}

// ---------------------------------------------------------------------------
// The walker — subpath-aware flattening (private: subpath structure matters
// for winding/parity; external consumers get the flat list below)
// ---------------------------------------------------------------------------

/**
 * Flatten commands into SUBPATHS (one polyline per moveto). Rules:
 *   - a drawing command before any moveTo implicitly starts at (0,0)
 *     (the browser behavior for a path that does not begin with M);
 *   - closePath appends the subpath start when the current point differs
 *     (an explicit closing segment; a zero-length close is a no-op);
 *   - curves are subdivided adaptively to `eps`; a zero-radius arc is a
 *     straight line (SVG spec); arcs otherwise become ≤90° cubics first.
 */
function flattenSubpaths(
  cmds: readonly PathCommand[],
  eps: number,
): readonly (readonly Pt[])[] {
  const subpaths: Pt[][] = [];
  let current: Pt | null = null;
  let start: Pt = [0, 0];

  const ensureSubpath = (): Pt => {
    if (current === null) {
      current = [0, 0];
      start = [0, 0];
      subpaths.push([current]);
    }
    return current;
  };
  const append = (pt: Pt): void => {
    const sub = subpaths[subpaths.length - 1];
    if (sub) sub.push(pt);
  };

  for (const cmd of cmds) {
    switch (cmd.type) {
      case "moveTo": {
        current = [cmd.x, cmd.y];
        start = current;
        subpaths.push([current]);
        break;
      }
      case "lineTo": {
        ensureSubpath();
        current = [cmd.x, cmd.y];
        append(current);
        break;
      }
      case "curveTo": {
        const from = ensureSubpath();
        const out: Pt[] = [];
        flattenCubic(
          from,
          [cmd.x1, cmd.y1],
          [cmd.x2, cmd.y2],
          [cmd.x, cmd.y],
          eps,
          0,
          out,
        );
        current = [cmd.x, cmd.y];
        for (const pt of out) append(pt);
        break;
      }
      case "quadTo": {
        const from = ensureSubpath();
        const out: Pt[] = [];
        flattenQuad(from, [cmd.x1, cmd.y1], [cmd.x, cmd.y], eps, 0, out);
        current = [cmd.x, cmd.y];
        for (const pt of out) append(pt);
        break;
      }
      case "arcTo": {
        const from = ensureSubpath();
        if (
          cmd.rx === 0 ||
          cmd.ry === 0 ||
          (from[0] === cmd.x && from[1] === cmd.y)
        ) {
          // Spec: a zero radius (or a zero-length arc) is a straight line.
          current = [cmd.x, cmd.y];
          append(current);
          break;
        }
        const cubics = arcToCubics(
          from[0],
          from[1],
          cmd.rx,
          cmd.ry,
          cmd.xAxisRotation,
          cmd.largeArcFlag,
          cmd.sweepFlag,
          cmd.x,
          cmd.y,
        );
        let prev: Pt = from;
        for (const c of cubics) {
          const out: Pt[] = [];
          flattenCubic(prev, c.c1, c.c2, c.p, eps, 0, out);
          for (const pt of out) append(pt);
          prev = c.p;
        }
        current = [cmd.x, cmd.y];
        break;
      }
      case "closePath": {
        if (current !== null) {
          if (current[0] !== start[0] || current[1] !== start[1]) {
            append([start[0], start[1]]);
          }
          current = [start[0], start[1]];
        }
        break;
      }
    }
  }

  return subpaths;
}

/**
 * Flatten parsed path commands into a polyline point list (plan §2.1.8:
 * "Bézier flattening … → polyline point list"). Subpath boundaries are
 * flattened away here — closed subpaths end on their start point.
 */
export function flattenPath(
  cmds: readonly PathCommand[],
  epsPx: number = DEFAULT_FLATTEN_EPS,
): readonly Pt[] {
  const out: Pt[] = [];
  for (const sub of flattenSubpaths(cmds, epsPx)) {
    for (const pt of sub) out.push(pt);
  }
  return out;
}

// ---------------------------------------------------------------------------
// pointInPath — fill containment (nonzero winding / evenodd parity)
// ---------------------------------------------------------------------------

/**
 * Point-in-path fill test (plan §2.1.8): flatten, then per closed contour
 * count ray crossings to +∞. nonzero = winding number ≠ 0 (opposite-wound
 * subpaths cancel → holes); evenodd = crossing parity. Every subpath is
 * treated as a CLOSED contour for fill purposes (SVG fill semantics — an
 * unclosed subpath is implicitly closed for filling, the closing segment
 * is only not stroked).
 *
 * Recorded boundary convention: the crossing test is half-open
 * ((y1 > py) !== (y2 > py)), so points exactly on an edge/vertex resolve
 * deterministically but asymmetrically (edge "inside" depends on the
 * edge's direction) — the same convention mainstream rasterizers use.
 */
export function pointInPath(
  pt: readonly [number, number],
  cmds: readonly PathCommand[],
  rule: "nonzero" | "evenodd",
): boolean {
  const subpaths = flattenSubpaths(cmds, DEFAULT_FLATTEN_EPS);
  const [px, py] = pt;
  let winding = 0;
  let crossings = 0;

  for (const sub of subpaths) {
    const n = sub.length;
    if (n < 2) continue;
    for (let i = 0; i < n; i += 1) {
      const a = sub[i];
      const b = sub[(i + 1) % n];
      if (!a || !b) continue;
      // Half-open vertical crossing test + x-intercept comparison.
      if (a[1] > py !== b[1] > py) {
        const xInt = a[0] + ((py - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
        if (xInt > px) {
          crossings += 1;
          winding += b[1] > a[1] ? 1 : -1;
        }
      }
    }
  }

  return rule === "evenodd" ? crossings % 2 === 1 : winding !== 0;
}

// ---------------------------------------------------------------------------
// Local box of a path (the "bbox" of the §7-S2 path.ts surface)
// ---------------------------------------------------------------------------

/**
 * Axis-aligned box of the FLATTENED path in local coordinates (accurate to
 * the flattening epsilon, 0.25 user units at the default). The world box
 * (× transform) is `pathWorldBox` in geometry.ts — it needs the matrix
 * layer, which is why this helper (and not pathWorldBox) lives here.
 *
 * Defensive: a malformed `d` yields a zero-area box at the origin instead
 * of throwing — geometry queries must never crash the editor (S4's parser
 * rejects malformed `d` before a shape ever reaches the model; this guard
 * covers hand-constructed shapes).
 */
export function pathLocalBox(shape: PathShape): WorldBox {
  let cmds: readonly PathCommand[];
  try {
    cmds = parsePath(shape.d);
  } catch (err) {
    if (err instanceof PathParseError) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    throw err;
  }
  const points = flattenPath(cmds);
  if (points.length === 0) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}