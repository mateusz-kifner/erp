// Per-kind property applicability (TODO 6.14c — Model the Domain): the ONE
// source of truth for WHICH property groups each shape kind supports, so UI
// surfaces (the properties panel now, the 6.14d context menu next) read a
// map instead of re-deriving per-kind knowledge from scattered conditionals.
//
// What varies and what does not:
//   - PAINT is universal — ShapeBase carries `style` for every kind, so
//     fill/stroke/strokeWidth/opacity controls apply to all six kinds.
//   - ROTATION is universal — ShapeBase carries `transform` for every kind
//     (the panel's single-selection gate is a UI decision, not a kind one).
//   - GEOMETRY varies — rect/ellipse/line carry editable numeric fields
//     (§2.1.7); path/polyline/polygon geometry (`d`, `points`) has no v1
//     field inputs until the deferred vertex editor (§2.1.8), so they get
//     the bbox readout only.
//
// The Record<ShapeKind, …> is TOTAL: a new kind fails typecheck here until
// it is classified, so no surface can silently drop one. The typed per-kind
// field RENDERING stays in the panel's switch (this map decides
// applicability, never layout). Plain data — no React, no DOM (§3.1).

import type { ShapeKind } from "./model";

/** Which geometry editing a shape kind supports. */
export type GeometryCapability =
  /** Editable numeric geometry fields (§2.1.7). */
  | "inputs"
  /** Bbox readout only — no field inputs until the vertex editor (§2.1.8). */
  | "readonly";

/** TODO 6.14c — the per-kind classification (total over ShapeKind). */
export const SHAPE_GEOMETRY_CAPABILITIES: Record<
  ShapeKind,
  GeometryCapability
> = {
  rect: "inputs",
  ellipse: "inputs",
  line: "inputs",
  path: "readonly",
  polyline: "readonly",
  polygon: "readonly",
};