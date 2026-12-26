// @bluevoid/svg-editor — the SVG editor (step 6.8; design:
// docs/svg-editor-plan.md).
//
// Architecture bar (operator: "extensible", "speed and extensability"):
// the ROOT export (this file) is the PURE core — zero React imports, zero
// DOM access at module scope, zero runtime dependencies. It owns the
// document model, the version-cached external store (./external-store),
// the command/transaction layer, the extensible tool registry and the SVG
// serialization.
//
// PC33 (operator: "move SVG editor to packages") moved the WHOLE editor
// into this package: the React UI layer — the useSyncExternalStore bridge,
// the SVG.js render driver, canvas, toolbar and panels (formerly
// apps/web's page-components/erp/svg-editor) — lives in ./ui, behind the
// subpath exports (./page, ./shortcuts), and is never re-exported through
// this file. The UI subscribes to / commits through the core, never the
// reverse.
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