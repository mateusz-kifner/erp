// Plain-SVG serialization (step 6.8, stage S4; design:
// docs/svg-editor-plan.md §4.1 + the P2 rows §2.1.6 opacity / §2.1.8 path
// fidelity).
//
// The single output authority (§4.1): a document in, a maximum-compatibility
// plain-SVG string out — no editor metadata, no DOM, no svg.js (this is NOT
// `outerHTML` of a live canvas: svg.js injects xmlns/version/xlink extras and
// the overlay group lives in the DOM — §1.3 probe). Pure string construction;
// the same function serves the S11 download, the future PNG export (#20, the
// only DEFERRED row) and any server-side rendering.
//
// Recorded output rules (§4.1 / §2.1.6 / §2.1.8; judgment calls marked):
//   - numbers rounded to 3 decimals — the ONLY normalization in the pipeline
//     (§2.1.8). Rounding is idempotent, so serialize(parse(serialize(doc)))
//     is string-stable from the first serialization on (pinned in
//     round-trip.test.ts).
//   - `null` paint → `fill="none"` / `stroke="none"` — explicit, never
//     omitted: the SVG initial fill is BLACK, so omission would lie
//     (recorded judgment).
//   - identity transform → attribute omitted; opacity 1 → attribute omitted
//     (§4.1 / §2.1.6 — omit-the-default discipline). Both omission checks run
//     on the ROUNDED components, so near-identity values (rotate(360)'s
//     2.4e-16 sin residue; opacity 1.0000000001) omit too — and stay omitted
//     after a parse→serialize cycle (stability).
//   - path `d` emitted VERBATIM (§2.1.8 — the lexical-fidelity pin; the risk
//     §8.13 fixture test breaks on purpose if this ever normalizes);
//     `fill-rule` always emitted (plan-literal §4.1 snippet — judgment: the
//     plan enumerates omit-the-default only for transform/opacity).
//   - attribute values are XML-escaped (& < > ") — the parser's DOM undoes
//     the escaping, so `d` string identity survives the round trip.
//   - document order = z-order = element order (first = bottom).
//   - output shape: one element per line, 2-space indent, self-closing tags,
//     trailing newline (recorded cosmetic judgment — semantics identical).
//
// Assumes model well-formedness: finite geometry everywhere (the tools, the
// reducers and the S4 parser all guarantee finiteness); no defensive coercion
// here.

import type {
  CanvasBackground,
  EditorDocument,
  Matrix6,
  Shape,
  Style,
} from "./model";
import {
  canvasGradientLine,
  IMAGE_FIT_PRESERVE_ASPECT_RATIO,
} from "./model";

/** Decimal places for every serialized number (§4.1 — the only normalization). */
const DECIMAL_PLACES = 3;
const SCALE = 10 ** DECIMAL_PLACES;

/** Round to 3 decimals and format. String(-0) === "0" — no negative zeros in output. */
function fmt(value: number): string {
  return String(Math.round(value * SCALE) / SCALE);
}

/** XML-escape an attribute value (§4.1 plain-SVG output). */
function escapeAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/**
 * The transform attribute value, or null when the matrix IS the identity.
 * Identity is tested on the ROUNDED components (stability argument above);
 * the emitted syntax is exactly what parse.ts's transform parser accepts —
 * the S3 handoff's round-trip pin.
 */
function fmtTransform(matrix: Matrix6): string | null {
  const [a, b, c, d, e, f] = matrix;
  const parts = [fmt(a), fmt(b), fmt(c), fmt(d), fmt(e), fmt(f)];
  if (
    parts[0] === "1" &&
    parts[1] === "0" &&
    parts[2] === "0" &&
    parts[3] === "1" &&
    parts[4] === "0" &&
    parts[5] === "0"
  ) {
    return null;
  }
  return `matrix(${parts.join(" ")})`;
}

/** The shared style attributes (§4.1 order; opacity omitted at 1 — §2.1.6). */
function fmtStyle(style: Style): string {
  const parts = [
    `fill="${style.fill === null ? "none" : escapeAttr(style.fill)}"`,
    `stroke="${style.stroke === null ? "none" : escapeAttr(style.stroke)}"`,
    `stroke-width="${fmt(style.strokeWidth)}"`,
  ];
  if (fmt(style.fillOpacity) !== "1") {
    parts.push(`fill-opacity="${fmt(style.fillOpacity)}"`);
  }
  if (fmt(style.strokeOpacity) !== "1") {
    parts.push(`stroke-opacity="${fmt(style.strokeOpacity)}"`);
  }
  return parts.join(" ");
}

/** `points="x,y x,y …"` — number pairs, 3-decimal like everything else (§2.1.8). */
function fmtPoints(points: readonly (readonly [number, number])[]): string {
  return points.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(" ");
}

/** One shape → one element line. */
function serializeShape(shape: Shape): string {
  const style = fmtStyle(shape.style);
  const transform = fmtTransform(shape.transform);
  const tail = transform === null ? "" : ` transform="${transform}"`;
  switch (shape.kind) {
    case "rect":
      return `  <rect x="${fmt(shape.x)}" y="${fmt(shape.y)}" width="${fmt(shape.width)}" height="${fmt(shape.height)}" ${style}${tail}/>`;
    case "ellipse":
      return `  <ellipse cx="${fmt(shape.cx)}" cy="${fmt(shape.cy)}" rx="${fmt(shape.rx)}" ry="${fmt(shape.ry)}" ${style}${tail}/>`;
    case "line":
      return `  <line x1="${fmt(shape.x1)}" y1="${fmt(shape.y1)}" x2="${fmt(shape.x2)}" y2="${fmt(shape.y2)}" ${style}${tail}/>`;
    case "path":
      // `d` VERBATIM (§2.1.8) — escaping is XML-level only and round-trips.
      return `  <path d="${escapeAttr(shape.d)}" fill-rule="${shape.fillRule}" ${style}${tail}/>`;
    case "polygon":
      return `  <polygon points="${fmtPoints(shape.points)}" ${style}${tail}/>`;
    case "polyline":
      return `  <polyline points="${fmtPoints(shape.points)}" ${style}${tail}/>`;
    default:
      // The v1 union is closed — a new kind MUST add a case above (the
      // additive-union promise, §3.3); fail loudly instead of emitting
      // something unparseable.
      throw new Error(
        "serializeShape: uncovered shape kind — add a serializer case",
      );
  }
}

/**
 * The canvas-background paint, serialized (TODO 6.14f export decision).
 *
 * DECISION (recorded): the export EMITS the background. Reasoning — the page
 * paint is DOCUMENT state the operator deliberately set and sees on the
 * canvas, so dropping it from the download would make the file lie about the
 * document (the same "omission would lie" principle this serializer already
 * applies to null paints — see the header). Gradient and image are first-
 * class SVG constructs (linearGradient / image), so they serialize to plain,
 * maximum-compatibility SVG with no editor metadata.
 *
 * The CHECKERBOARD is NOT emitted: it is VIEW state (showCheckerboard,
 * §2.1.1 — a transparency visualization), never part of the document. A
 * translucent color/gradient/image therefore exports over transparency, which
 * is the honest representation of what the document holds.
 *
 * ONE-WAY SEAM (recorded): parse.ts does NOT reconstruct a document-level
 * background — an imported full-canvas rect is indistinguishable from a
 * user-drawn rect, and lifting it would be a guess. So the background is
 * export-only; the round-trip string-stability contract (§4.2) is pinned for
 * shape content, and a background survives a draft (JSON) round-trip, not an
 * SVG-text one. Emitted BEFORE the shapes (bottom-most), like the live page.
 *
 * Returns the lines to emit (defs block for a gradient + the paint element),
 * or an empty array when there is no background.
 */
function serializeBackground(
  background: CanvasBackground | null | undefined,
  width: number,
  height: number,
): string[] {
  if (background === null || background === undefined) return [];
  const w = fmt(width);
  const h = fmt(height);
  const rectOpen = `  <rect x="0" y="0" width="${w}" height="${h}"`;
  switch (background.kind) {
    case "color":
      return [`${rectOpen} fill="${escapeAttr(background.color)}"/>`];
    case "gradient": {
      // The gradient line over the page (shared math with the renderer — one
      // authority, canvasGradientLine). userSpaceOnUse so the angle maps
      // directly to page coordinates.
      const line = canvasGradientLine(width, height, background.angle);
      const id = "svg-editor-canvas-bg";
      return [
        "  <defs>",
        `    <linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(
          line.x1,
        )}" y1="${fmt(line.y1)}" x2="${fmt(
          line.x2,
        )}" y2="${fmt(line.y2)}">`,
        `      <stop offset="0" stop-color="${escapeAttr(background.from)}"/>`,
        `      <stop offset="1" stop-color="${escapeAttr(background.to)}"/>`,
        "    </linearGradient>",
        "  </defs>",
        `${rectOpen} fill="url(#${id})"/>`,
      ];
    }
    case "image":
      return [
        `  <image x="0" y="0" width="${w}" height="${h}" preserveAspectRatio="${
          IMAGE_FIT_PRESERVE_ASPECT_RATIO[background.fit]
        }" href="${escapeAttr(background.src)}"/>`,
      ];
  }
}

/**
 * Serialize a document to a plain-SVG string (§4.1) — the download format,
 * the round-trip guarantee's output half, and the future PNG/SSR source.
 *
 * Round-trip contract (§4.2, test-pinned in round-trip.test.ts):
 *   - serialize(parse(serialize(doc))) === serialize(doc) — string-stable;
 *   - parse(serialize(doc)) ≡ doc for imported documents (values within the
 *     3-decimal rounding); `d` strings survive with IDENTITY.
 */
export function serializeDocument(document: EditorDocument): string {
  const width = fmt(document.canvas.width);
  const height = fmt(document.canvas.height);
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    // The background paint (TODO 6.14f) sits at the BOTTOM — defs (gradient)
    // then the paint element — before the shapes (document order = z-order).
    ...serializeBackground(
      document.canvas.background,
      document.canvas.width,
      document.canvas.height,
    ),
    ...document.shapes.map((shape) => serializeShape(shape)),
    "</svg>",
  ];
  return `${lines.join("\n")}\n`;
}