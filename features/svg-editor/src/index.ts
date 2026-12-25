// @bluevoid/svg-editor — the plain-TS core of the SVG editor (step 6.8;
// design: docs/svg-editor-plan.md).
//
// Architecture bar (operator: "extensible", "speed and extensability"):
// this package is a PURE library — zero runtime dependencies, zero React
// imports, zero DOM access at module scope. It owns the document model,
// the version-cached external store (./external-store), the command/
// transaction layer, the extensible tool registry and the SVG
// serialization. The ONLY React seam is a useSyncExternalStore bridge hook
// in apps/web, and the ONLY SVG.js seam is a render driver in apps/web —
// both subscribe to / commit through this package, never the reverse.
export * from "./external-store";
export * from "./model";
export * from "./shape-capabilities";
export * from "./commands";
export * from "./path";
export * from "./geometry";
export * from "./snapping";
export * from "./serialize";
export * from "./parse";
export * from "./persistence";
export * from "./tools/draw-tools";
export * from "./tools/registry";
export * from "./tools/select-tool";
export * from "./tools/types";