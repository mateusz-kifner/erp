# Step 6 — SVG editor program plan (TODO 6.8)

> **Status:** plan complete + sync-path proof landed (stage P). 2026-12-24, branch `new_2026`, base HEAD `eb54b3ed`.
> This document opens the TODO box "6.8 SVG editor program" (added unchecked; a later closeout stage checks it when the whole program lands). Format precedents: `docs/step6-email-modernization-plan.md`, `docs/step4-ws-design.md`.
> Every claim is evidence-backed: repo file:line cites, installed-dist cites (`@svgdotjs/svg.js` 3.2.12 in `apps/web/node_modules`, `react-dom` 19.3.1 in `node_modules/.pnpm`), npm/GitHub registry facts, or **run proofs** (§1.2, §1.3, §9 — commands + outputs recorded).
> Operator asleep — every decision below is recorded with its rationale. The operator's three binding instructions frame everything: (1) extensible architecture, worked on EXTRA HARD (§3); (2) prioritize speed and extensability; (3) the suggested `useSyncExternalStore` ("useExternalStore") sync path — **verified, PROVEN, and adopted** (§1.2). Naming note, recorded once: the API is React's `useSyncExternalStore`; the operator's "useExternalStore hook" is read as that API throughout.
> No full implementation in this stage — one working proof (the spike) + the seeded store foundation it produced, then cleanup.

## 0. Decisions at a glance

| Area | Decision |
|---|---|
| Sync path | **PROVEN — adopted.** Plain-TS version-cached store (`features/svg-editor/src/external-store.ts`, seeded by the spike) + a memoized-selector `useSyncExternalStore` bridge hook as the ONLY React seam. Dev + production probes green: zero hydration mismatches, non-React mutations drive React re-renders, the uncached-getSnapshot loop failure mode demonstrated and fixed (§1.2). |
| Architecture | **Hexagonal editor core** — pure-TS document model + tool registry behind the version-cached store; React subscribes through one bridge hook; **SVG.js is a swappable render driver** fed attribute-level writes only. Tools never touch React/DOM; the DOM never owns state (§3). |
| Source of truth | **The plain-TS model, NOT the SVG DOM.** SVG.js manipulates a live DOM node from plain TS (proven), but geometry, hit-testing and transform math live in pure TS so everything is testable headless and the driver is replaceable (§1.3, §3.2). |
| Library | **`@svgdotjs/svg.js` 3.2.12** (current v3; operator's choice binding — no blocking flaw found). Installed in `apps/web`. Maintenance facts + the two headless bans it forces recorded (§1.3). |
| Scope v1 | Local-file in, local-file out: open `.svg` (supported subset) or new canvas → draw rect/ellipse/line → select → move/scale/rotate → restyle fill/stroke/width → resize canvas → undo/redo → download edited `.svg`. 13 IN / 12 DEFERRED / 4 REJECTED adjudications (§2). |
| Placement | `features/svg-editor` package (`@bluevoid/svg-editor`, pure core, zero runtime deps) + `apps/web` UI under `page-components/erp/svg-editor/` + route `/erp/svg-editor` (requireEmployee) — the chat/email ownership pattern (feature owns logic, app owns UI glue) with no schema/router (no server surface). |
| Components | App-local `@/components/ui` primitives (Select, Input, Slider, Popover, Button, Label…) + the existing ColorPicker parts (Popover+ColorArea+HueSlider+InputColor pattern, `EditableColor.tsx` precedent) — NOT `@bluevoid/ui`; the 6.5 sweep reconciles later (§5.2). |
| Staging | S0 (done — this stage) + S1…S9, one per concern, each battery-green offline (§7). |

Rejected alternatives (reasoning in §3/§4): SVG-DOM-as-source-of-truth (svg.js-first), a React-context/state-library store, module-singleton stores, svg.js positional sugar (`move`/`center`) in the renderer, `outerHTML` as the download format, `@svgdotjs/svg.select.js` for selection in v1, zoom/pan plugin in v1.

## 1. Evidence

### 1.1 What exists today

- **svg.js history:** the legacy root pins `@svgdotjs/svg.js: 3.2.4` (`package.json:59`); the step-3 audit adjudicated it *not needed* — its only legacy consumer chain is dead code, commented out in the legacy order page (`TODO.md:59`). So this program is svg.js's **first live consumer** in the new app; nothing legacy constrains its use. This stage installs the current v3 (`3.2.12`) in `apps/web` (`apps/web/package.json`, deps).
- **App-local component inventory (surveyed, `apps/web/src/components/ui/`):** `Select`, `Slider`, `Input`, `Label`, `Button`, `Popover`, `Toggle`, `Tabs`, `ScrollArea`, `Tooltip`/`SimpleTooltip`, `Command`, `Dialog`, `Sheet`, `Card`, `Separator`, plus the custom **ColorPicker kit** (`ColorPicker/useColor.tsx` — tinycolor2 HSVA state; `InputColor.tsx`, `ColorArea.tsx`, `HueSlider.tsx`, `AlphaSlider.tsx`, `ColorSwatches.tsx`, `colors.json`). Composition precedent: `page-components`… `components/editable/EditableColor.tsx:1-70` (Popover + InputColor + useColor + swatch names). Everything the editor UI needs already exists locally — no new primitives.
- **Route convention:** `routes/erp/calendar.tsx` — `createFileRoute("/erp/calendar")` + `beforeLoad: requireEmployee()` + redirect on gate failure + page body in `page-components/erp/calendar/`. The editor route copies this shape.
- **Navigation convention:** `components/layout/Navigation/navigationData.tsx` — entries with hardcoded Polish `label`, `Icon` (tabler), `href`, `entryName` (matched against `pathname.split("/")[2]`), `gradient`; `debug: true` hides from the rail. New visible entries follow chat's shape (`navigationData.tsx:70-77`).
- **i18n:** `packages/i18n` — `useTranslation()` returns the whole typed dictionary (`react.tsx:80-86`, types derived from `en.json`, `locales.ts:33-38`); nested feature namespaces are the established pattern (`chat` at `locales/en.json:176+`); a parity test pins en/pl structural identity (`i18n.test.ts`). Default locale `pl`.
- **Toasts:** sonner `Toaster` mounted in the `/erp` layout (`routes/erp.tsx`) — editor toasts need no new wiring.
- **Test landscape:** every feature/package has vitest (`features/chat/package.json` — vitest 5.1.2, `biome lint src`, `tsconfig.build.json` excluding tests from emit); `packages/ui` runs a jsdom environment (`vitest.config.ts`). **`apps/web` has NO test script today** (its `package.json` scripts: dev/build/lint/typecheck only — recorded in the step-4 design §8 stage C); S4 adds the first app-level runner, scoped to the editor surface (§6).
- **Hydration baseline:** `/home/tyfon/ERP_ARTIFACTS/step6-verify-pages-report.md` — 0 production hydration mismatches app-wide; dev-only Radix/devtools artifacts documented and adjudicated there. The spike and every GUI stage hold to that bar.
- **Feature-package pattern:** `features/chat/package.json` + `pnpm-workspace.yaml` (`features/*` glob; "packages are consumed as source via their exports, never as build artifacts"). The new package follows it exactly — with **zero runtime dependencies** (no schema, no router: the editor has no server surface at all).

### 1.2 MANDATORY PROOF — the sync path (operator suggestion #3): **PROVEN**

A working spike ran the exact suggested architecture inside THIS app (TanStack Start, SSR + hydration): a plain-TS module with zero React imports holding editor-like state, mutated from **non-React handlers** (a `setInterval` timer and a raw `addEventListener("pointermove")` DOM listener), with React components subscribing via `useSyncExternalStore` + selector-based subscriptions.

**What was built (and what remains):**

- **Kept (durable):** `features/svg-editor` package with `src/external-store.ts` — the version-cached store the editor is built on — and `src/external-store.test.ts` (10 tests, all green offline): snapshot identity caching, one-new-reference-per-commit, no-op-set guard, subscribe/notify/unsubscribe (incl. mid-notify unsubscribe), instance independence, **pinned server snapshot** (creation-time state immune to client commits — the SSR/hydration determinism guarantee), factory-per-instance semantics.
- **Deleted (throwaway, per the stage brief):** the spike route `apps/web/src/routes/svg-editor-spike.tsx` (fixed readouts + timer/DOM-listener mutations + a DEV-only "naive" component demonstrating the pitfall). `routeTree.gen.ts` restored to its committed state. Landmine refinement recorded: bare `pnpm --filter @bluevoid/web generate-routes` (`tsr generate`) **drops the trailing `declare module "@tanstack/react-start"` block** the Start plugin appends during vite runs — after any route add/remove, verify the diff and `git checkout` the tree if the route set is unchanged (as here).
- **Recorded in this doc so nothing is lost with the route:** the bridge hook implementation (§3.4 — port it verbatim in S4) and both failure-mode lessons (§3.4, §8.4).

**Commands + outputs (full JSON in `/tmp/opencode/step68-spike-dev.json` / `step68-spike-prod.json`):**

```
dev:   pnpm --filter @bluevoid/web dev            # vite dev --port 3000
       node /tmp/opencode/step68-spike-probe.mjs --env=dev     → VERDICT: PASS (16/16 checks)
prod:  pnpm --filter @bluevoid/web build
       pnpm --filter @bluevoid/web exec vite preview --port 3001
       node /tmp/opencode/step68-spike-probe.mjs --env=prod    → VERDICT: PASS (13/13 checks)
```

Dev probe results (excerpt — all 16 PASS):

- SSR HTML renders the store's **initial** state (tick 0, ops 0, pointer 0,0) — server markup deterministic; no naive section in SSR HTML (mount-gated).
- Hydration marker: React fiber/props keys attached; **zero hydration-mismatch messages** (the step6-verify bar, held in dev).
- **Non-React mutation paths drive React:** timer commits re-rendered components with no React involvement (tick 2→6 over ~1.2 s); a raw DOM `pointermove` listener moved the pointer readout (0,0 → 220,84); the React-handler path (+5 ops) works too — all three commit into the same store.
- **Selector granularity:** the pointer readout re-rendered +0 times on an ops-only commit; tick readout renders stayed bounded (+4 over ~1.2 s ≈ the commit count) — no phantom renders.
- **The pitfall, proven:** the naive component (`getSnapshot: () => ({ ...store.getSnapshot() })` — fresh object per call) tripped React 19's dev warning *"The result of getSnapshot should be cached to avoid an infinite loop"* (emitted from `react-dom-client.development.js:8512`, verified in the installed dist) and looped past a 60-render safety cap into its ErrorBoundary. The memoized-selector bridge on the same store: zero warnings, bounded renders.

Prod probe results (excerpt — all 13 PASS): naive section absent (DEV-gated), **zero console errors of any kind**, zero hydration mismatches, zero pageerrors, zero failed requests; timer/DOM-listener/React mutation paths and selector granularity all behave identically in the production bundle.

**Verdict: the operator's sync path is PROVEN and adopted.** No fallback needed. The two lessons that shaped the design:

1. **Snapshot-caching discipline is load-bearing** — the store caches one reference per version; the bridge memoizes selector output per snapshot reference (§3.4). Both halves are required; the store test pins the first, the hook tests (S4) will pin the second.
2. **Render purity is not optional in this stack** — the first spike run produced a REAL hydration mismatch (server text "1" vs client "2") from a ref counter incremented in the render body: client components can render more than once around hydration in dev (server renders once). Fixed by counting in an effect and patching the DOM (never in render). Rule recorded for all editor code: **render bodies stay pure; side effects live in effects/commands; the renderer is an idempotent `sync(state)`** (§8.4).

### 1.3 SVG.js research (`@svgdotjs/svg.js` 3.2.12 — installed, probed)

**Maintenance status (recorded facts, 2026-12-24):** latest v3 = **3.2.12** (npm registry `time.modified` 2026-12-21); **1,124,616 weekly downloads** (api.npmjs.org, 2026-12-16..22); GitHub `svgdotjs/svg.js`: 12,010 stars, **2 open issues**, pushed 2026-12-21, not archived; **MIT** (`package.json:70`). The unscoped `svg.js` name is the legacy 2.x line (latest 2.7.1, published 2022-11-23 — effectively EOL); the scoped v3 package is the maintained one and the one installed. Single-maintainer OSS risk recorded (§8.1) — mitigated architecturally by the render-driver seam (§3.2), not by substituting libraries (the operator's choice is binding; **no blocking flaw found**).

**Bundle size (measured on the installed 3.2.12 dist):** `dist/svg.min.js` 93,684 B raw / **30,035 B gzip**; `dist/svg.esm.js` 180,142 B raw / 42,120 B gzip (full ESM bundle; the library is near-monolithic in practice). The app's real added weight is measured in S5 (renderer stage); nothing in svg.js is currently in any shipped bundle (verified: zero `svgdotjs` strings in `dist/client/assets` after the spike build).

**API surface relevant to the tools (d.ts cites — `svg.js.d.ts`, identical surface in 3.2.4/3.2.12; 3.2.12 ships d.ts + dist only):**

- Factories on a container/doc: `rect(w,h)`, `circle(size)`, `ellipse(w,h)`, `line(x1,y1,x2,y2)`, plus `polygon/polyline/path/image/text/group` for future shape kinds (`svg.js.d.ts:1257-1286`).
- Element geometry + positional sugar: `x/y/ax/ay/dx/dy/cx/cy/dmove/move/center/size/width/height/viewbox` (`svg.js.d.ts:1020-1044`). **Spike fact:** `move`/`center` write BASE ATTRIBUTES (x/y or cx/cy), leaving `transform` untouched — they bake geometry, they do not compose matrices.
- Element transforms: `matrix()` getter/setter, `rotate(deg, cx?, cy?)`, `skew`, `scale(sx, sy?, cx?, cy?)`, `translate`, `relative`, `flip`, `untransform` (`svg.js.d.ts:1056-1073`; `sugar.js:70-71` — `rotate` delegates to `transform({rotate, ox, oy})`). `matrix()` **setter** writes `transform="matrix(...)"` (probed); identity needs `untransform()` for clean output.
- `Matrix` is a **pure math type** — `multiply/lmultiply/scale/rotate/translate/flip/skew/inverse/toArray` (`svg.js.d.ts:640-666`); probed fully headless (translate+rotate compose, inverse round-trips, no DOM involved).
- DOM↔model mapping: `data()` (attribute bag) and `memory()` (per-element JS bag) both probed working; `SVG(node)` adoption (`adopter.js:16-17`) returns the existing instance (`node.instance`).
- Events: `.on(events, listener)` delegates to native listeners (probed: `dispatchEvent(new PointerEvent(...))` fires svg.js handlers in jsdom).
- Headless support is **by design**: `registerWindow(win, doc)` / `withWindow` are public exports of 3.2.12 (dist export list, verified at runtime) — svg.js's own Node tests use them.

**Headless (jsdom) probe battery — `/tmp/opencode/svgjs-jsdom/research.mjs`, 20/22 ok; the 2 failures are the load-bearing findings:**

| Fact | Evidence |
|---|---|
| `SVG(liveElement)` wraps a live DOM node from plain TS, no React | OK — `doc.node === stage`, ctor `Svg` |
| Shape factories + `fill`/`stroke`/`stroke-width` → exact DOM attributes | OK — rect/circle/ellipse/line all verified |
| `rotate(deg, cx, cy)` + `scale(sx, sy, cx, cy)` with EXPLICIT centers → `transform="matrix(...)"` | OK — matrix attrs verified |
| `matrix()` getter, pure `Matrix` math, `.on()`+dispatch, `data()`/`memory()`, `clear()` reconciliation, `outerHTML` | OK |
| **`rotate(deg)` with DEFAULT origin FAILS headless** — origin defaults to bbox center → `getBBox` (absent in jsdom): "clone.node.getBBox is not a function" | FAIL (by design of the probe — the ban below) |
| **`bbox()` fails headless** (same getBBox gap; `Box.js:146`) | FAIL (expected) |
| `elementFromPoint` / `getScreenCTM` **not implemented in jsdom** (no layout) | recorded |
| `outerHTML` adds `xmlns`/`version`/xlink extras svg.js injects | recorded — download uses the pure serializer, not `outerHTML` (§4.1) |

**Consequences (architecture inputs, all load-bearing):**

1. **Renderer ban-list:** the SVG.js driver may only use bbox-free, layout-free APIs — `attr()`, `plot()`, `matrix()`/`untransform()`, factories, `on()`, `data()`, `remove()`/`clear()`. **Banned:** positional sugar (`move`/`center`/`dx`/`dy` — they bake attributes), bbox defaults (`rotate` without center), `bbox()`, `pointed.js` getters (`x/y/width/height` — bbox-dependent, `pointed.js:6-20`), `dmove`/`screenCTM` geometry (`containerGeometry.js`). All geometry is computed in pure TS (§3.3) — which also removes any layout dependency from the editor and keeps every jsdom test honest.
2. **Hit-testing is pure TS, not the DOM:** `elementFromPoint`/`getScreenCTM` don't exist headless and are layout-bound anyway; selection/handle hit-tests run on model geometry with an injected transform (browser: one `getScreenCTM().inverse()` per gesture in `SvgCanvas`; tests: identity/synthetic matrices).
3. **The integration seam is safe:** SVG.js operates a live SVG node from plain TS with zero React — exactly the "render driver" role §3.2 assigns it.

## 2. Feature inventory and adjudications

Bar: the operator's words — "simple SVG editor component … works ONLY with local files … allow DOWNLOAD … settings with canvas size … tools: move/scale/rotate, rectangle, circle/ellipse, line … customize fill and stroke … SVG.js … shadcn … extensible, speed". Nothing is expanded silently; every adjacent feature is adjudicated here.

| # | Feature | Verdict | Rationale |
|---|---|---|---|
| 1 | Open local `.svg` (File API, no upload) | **IN** | Operator: local-files-only workflow; parser §4.2 (supported subset, skips counted). |
| 2 | Download edited SVG | **IN** | Operator's core requirement; pure serializer §4.1 → Blob → object URL. |
| 3 | Canvas size setting | **IN** | Operator: "settings with an option to change canvas size" — width/height inputs + presets (§5.3); maps to svg width/height/viewBox. |
| 4 | Tool: select + move/scale/rotate | **IN** | Operator tool (1); selection box with 8 scale handles + rotate handle (§3.5). |
| 5 | Tool: rectangle | **IN** | Operator tool (2). |
| 6 | Tool: circle/ellipse | **IN** | Operator tool (3); one ellipse tool, Shift constrains to a perfect circle (cheap, expected). |
| 7 | Tool: line | **IN** | Operator tool (4). |
| 8 | Fill customization | **IN** | Color (Popover picker + hex input) + "none" (§5.3); ColorPicker kit precedent. |
| 9 | Stroke customization | **IN** | Color + "none" + stroke width (Slider) — "customize fill and stroke" read as color+width; opacity deferred (#24). |
| 10 | Delete selected shape | **IN** | Any editor without delete is broken; Delete/Backspace + toolbar-free (keyboard; properties-panel button optional polish). |
| 11 | New / empty canvas | **IN** | Resets document to default canvas size; trivial over the command bus; the empty state needs an entry point. |
| 12 | Undo/redo | **IN** | The command bus (§3.6) is the mutation path anyway — the stacks are ~30 lines over it; an editor without undo is a user-hitting defect (accidental delete). v1-minimal: document mutations only (shapes/style/canvas), cap 100, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y + toolbar buttons. No partial/selective undo, no history panel. |
| 13 | Keyboard shortcuts | **IN (minimal set)** | V/R/C/L tools, Delete, Escape (deselect/cancel gesture), arrows nudge selection 1 px (Shift 10 px), Ctrl+Z/Y undo-redo. Scoped handler ignoring typing contexts (email-plan §4.6 pattern). Nothing beyond this set in v1. |
| 14 | Zoom / pan | **DEFERRED** | Not in the operator's list; "simple" + speed. View-state seam recorded (`EditorState.view` is additive; renderer applies viewBox from it); `@svgdotjs/svg.panzoom.js` is the noted later candidate — but the pure-geometry hit-testing stays correct because it works in user space. |
| 15 | Snapping / alignment guides | **DEFERRED** | Needs grid semantics first; `geometry.ts` is the home (shape-vs-shape edge/center comparison is pure math). First follow-up after zoom. |
| 16 | Grid | **DEFERRED** | Pairs with snapping; renderer overlay group is the drawing seam. |
| 17 | Multi-select | **DEFERRED (model open)** | Selection is `readonly string[]` from day one and transform commands operate on the selection — adding multi-select UI (shift-click, marquee) touches no core code. v1 UI: 0-or-1 selection. |
| 18 | Text tool | **REJECTED (v1)** | Not among the operator's four families; SVG text (fonts, editing, tspans) is its own project. Shape-union + registry keep it additive later. |
| 19 | Image embedding | **REJECTED (v1)** | Not requested; `<image>` + data-URI serialization is an additive shape kind. (Also sidesteps external-URL SVG bloat/XSS-adjacent surface in v1.) |
| 20 | Export PNG | **DEFERRED** | serialize → `<img>` → canvas rasterize is a small additive helper over §4.1; no v1 dependency either way. |
| 21 | Autosave / localStorage persistence | **DEFERRED** | The operator's stated workflow is open→edit→download; persistence adds a schema-evolution burden (stored docs outlive the model). Seam recorded: the whole document serializes with `serializeDocument` — persistence is a later stage, not a redesign. No `beforeunload` dirty-warning in v1 (recorded with it). |
| 22 | Object list / layers panel | **DEFERRED** | Z-order = document order (array); a panel is additive UI over `shapes`. Click-to-select on canvas (topmost hit) covers v1 navigation. |
| 23 | Z-order commands (bring/send forward-backward) | **DEFERRED** | Array reordering commands are trivial additions to the bus later; not in the operator's list. |
| 24 | Fill/stroke opacity | **DEFERRED** | `Style` carries only what v1 renders; opacity fields are additive (and the ColorPicker's alpha slider stays out of the v1 color UI with them). |
| 25 | Numeric geometry fields (x/y/w/h inputs) | **DEFERRED** | Transform tools cover v1 manipulation; the properties panel has the seam for readouts/inputs later. |
| 26 | Rounded corners (rect `rx`) | **REJECTED (v1)** | Not requested; one optional `Style` field away later. |
| 27 | Server upload / sync / storage of documents | **REJECTED** | Operator: "works ONLY with local files for now". No schema, no router, no migration — the program has zero server surface. |
| 28 | Path/polyline editing + full import fidelity | **DEFERRED** | Parser imports rect/circle/ellipse/line (+`matrix()` transforms); other elements/transform syntaxes are skipped with a counted toast (§4.2). Additive shape kinds later. |
| 29 | `@svgdotjs/svg.select.js` (selection plugin) | **REJECTED (v1)** | Selection is model-space and hit-tested in pure TS (§3.5) — testable, undo-aware, and consistent with the model-first truth; the plugin is DOM-coupled selection state a second source of truth. Revisit only if handle UX demands its polish. |

**Counts: IN 13 · DEFERRED 12 · REJECTED 4** (29 adjudicated rows).

**What "simple" means concretely — the v1 line:** open a local `.svg` (supported subset) or start a new canvas → draw rectangles/ellipses/lines → select → move/scale/rotate → change fill/stroke/stroke-width → resize the canvas → undo/redo → nudge/delete via keyboard → **download the edited `.svg`**. One document per session, single selection, three shape families, no view transforms, nothing persisted. Everything above that line is either deferred with a named seam or rejected as out of the operator's stated scope.

## 3. Architecture (the extra-hard section)

### 3.1 Module map + dependency direction

```
                     ┌──────────────────────────────────────────────────────┐
                     │ apps/web — framework glue (the ONLY side that knows  │
                     │ React, the DOM, and SVG.js)                          │
                     │                                                      │
 user pointer/keys ─▶│ SvgCanvas.tsx ─▶ active Tool ─▶ commands.dispatch    │
                     │   │  (getScreenCTM⁻¹ → pure geometry, injected)  │   │
                     │   ▼                                                   │
                     │ renderer.ts (SVG.js driver) ◀── EditorStore.commit   │
                     │   attr/plot/matrix ONLY; children + overlay <g> only │
                     │   React owns the <svg> element's own attributes      │
                     │                        ▲                             │
                     │ useSvgEditorStore.ts ──┼── useSyncExternalStore      │
                     │   (the ONLY React seam)│    (memoized selectors)     │
                     └────────────────────────┼─────────────────────────────┘
                                              ▼
   ┌────────────────────────────────────────────────────────────────────────┐
   │ features/svg-editor — @bluevoid/svg-editor, the PURE core              │
   │                                                                        │
   │  external-store.ts ✓(S0)   model.ts (S1)      geometry.ts (S1/S2)     │
   │  commands.ts + undo (S1)   tools/registry.ts (S2)                     │
   │  tools/select·rect·circle·line (S2)   serialize.ts (S3)  parse.ts (S3)│
   │                                                                        │
   │  ZERO runtime deps · ZERO React imports · ZERO DOM at module scope     │
   └────────────────────────────────────────────────────────────────────────┘

   Dependency direction: apps/web → @bluevoid/svg-editor → ∅.  Never reversed.
```

- **`features/svg-editor` (`@bluevoid/svg-editor`)** — the editor as a pure library: document model, version-cached store (seeded, §1.2), command bus with undo/redo, pure geometry, the tool registry + the four v1 tools, the serializer, the parser. Package pattern copied from `features/chat` (exports `./src/index.ts`, vitest, biome, `tsconfig.build.json` excluding tests). **Zero runtime dependencies** — enforced by review + the package's own `package.json` (no deps section beyond devDeps). No React import is even type-available there.
- **`apps/web/src/page-components/erp/svg-editor/`** — everything impure: the bridge hook, the SVG.js renderer/driver, the canvas component (pointer plumbing), toolbar/properties panels, file open/download, shortcuts. Page-component layout like every other domain → the 6.5 sweep finds it where it finds everything else (§8.10).
- **Why a package and not app-local modules:** the zero-React/zero-DOM boundary is *structural* (a package cannot import what it does not declare), the core is testable offline in milliseconds (node env, no jsdom needed for 90 % of it), and the "SVG.js is a swappable driver" claim is enforceable: swapping the library means rewriting `renderer.ts` in apps/web only. Speed priority is served by the same seam: tool/model work never waits on DOM questions.

### 3.2 Source of truth: the model, SVG.js as render driver (the adjudicated call)

**Decision: a plain-TS document model is the single source of truth; SVG.js renders it and nothing else.** The alternative (SVG-DOM-as-truth, "svg.js-first") was considered and rejected:

| | Model-first (chosen) | SVG-DOM-as-truth |
|---|---|---|
| Testability | Core is pure TS — node-env unit tests, ms-fast, offline (the spike proved the store layer; §1.2) | State lives in a live DOM — needs jsdom/browser for every assertion; geometry APIs (`getBBox`, `getScreenCTM`) are **absent headless** (§1.3) so the interesting 80 % is untestable offline |
| Undo/redo | Commands over immutable model + document snapshots (§3.6) — trivial | Shadow model or DOM-diffing; either way a second representation |
| Serialization | `serializeDocument(model)` — one pure function for download AND any future SSR/export (§4.1) | `outerHTML` of a canvas polluted by svg.js extras + selection overlay + editor attributes; cleanup parsing forever |
| Selection/handles | Pure geometry, model-space, consistent with hit-testing (§3.3) | DOM-coupled overlay state (the `svg.select.js` shape) |
| Extensibility (operator's bar) | New tool = registry entry over model commands; new shape kind = union member + reducer + renderer factory + serializer line | Every new capability fights the DOM's mutable, layout-dependent surface |
| What it costs | One sync function (`sync(state)`: state → DOM writes) + the bridge hook | — |

The sync cost is small and bounded: the renderer is an **idempotent keyed reconciliation** (add/update/remove by shape id) over a document of hundreds of nodes; v1 gestures commit per pointermove and React/`useSyncExternalStore` batch renders (§3.7 records the rAF-coalescing seam if profiling ever wants it). The spike proved the store half of this loop end-to-end in the real app (§1.2); §1.3 proved SVG.js can be driven attribute-only from plain TS, headless-testable via `registerWindow`.

### 3.3 Document model + pure geometry (`model.ts`, `geometry.ts` — S1)

```ts
// model.ts — plain data, immutable-by-convention (the store's contract, §3.4)
type Matrix6 = readonly [number, number, number, number, number, number]; // SVG affine, identity = [1,0,0,1,0,0]

interface Style {
  fill: string | null;        // CSS color or null = none
  stroke: string | null;
  strokeWidth: number;        // px, ≥ 0
}

interface ShapeBase {
  id: string;                 // session-local ("s1", "s2", … — per editor instance, §4.2)
  style: Style;
  transform: Matrix6;         // base geometry × transform = world placement
}
interface RectShape    extends ShapeBase { kind: "rect";    x: number; y: number; width: number; height: number }
interface EllipseShape extends ShapeBase { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number }
interface LineShape    extends ShapeBase { kind: "line";    x1: number; y1: number; x2: number; y2: number }
type Shape = RectShape | EllipseShape | LineShape;   // discriminated union — new kinds are ADDITIVE

interface EditorDocument {
  canvas: { width: number; height: number };  // the "canvas size setting" (px; viewBox "0 0 w h")
  shapes: readonly Shape[];                   // document order = z-order (first = bottom)
}

interface EditorState {
  document: EditorDocument;
  selection: readonly string[];   // v1 UI keeps 0..1; multi-select is open (#17)
  activeToolId: string;           // "select" | "rect" | "ellipse" | "line" | registered later
  canUndo: boolean;
  canRedo: boolean;               // stacks live OUTSIDE the snapshot (bus-internal) so the
                                  // snapshot stays plain serializable data (§3.6)
}
```

**Transform representation (recorded decision):** base geometry attributes + one affine `Matrix6` per shape — the SVG-native split (`<rect x y width height transform="matrix(…)">`). Chosen over baked geometry because rotation must survive further edits (a rotated rect is not an axis-aligned box), because serialization is then plain SVG (#2/#27-adjacent fidelity), and because hit-testing reduces to one matrix inverse in pure math. **All composition math lives in `geometry.ts`** — `mul`, `applyToPoint`, `invert`, `translate/scale/rotate` composition, `shapeLocalBox` (per kind), `worldBox` (local box × matrix, AABB), `pointInShape` (inverse-matrix point → kind containment; line = distance-to-segment ≤ max(strokeWidth, 4 px grab)), `topmostAt`, `handlePositions` (8 resize + 1 rotate handle, world space), `handleHit` (8 px radius). svg.js's own `Matrix` class is NOT used in the core (zero-dep bar) — the renderer converts `Matrix6` → svg.js `.matrix()` at the boundary. Every function is number-in/number-out: node-env unit tests, no DOM, no layout (§1.3 consequence 2).

### 3.4 The store contract + the bridge (the ONLY React seam)

`external-store.ts` (seeded, tested — §1.2) defines the contract: **cached snapshot per version · immutable commits · pinned server snapshot · synchronous notify**. On top of it, S1 adds the editor facade:

```ts
// commands.ts (S1) — the single mutation entry point
interface EditorCommands {
  dispatch(cmd: EditorCommand): void;   // model mutations — undoable (§3.6)
  select(ids: readonly string[]): void; // selection/tool — NOT undoable (recorded)
  setTool(id: string): void;
  undo(): void;
  redo(): void;
  reset(doc?: EditorDocument): void;    // "new canvas" / imported file load
}
createEditorStore(initial?: EditorDocument) → { store: ExternalStore<EditorState>, commands: EditorCommands }
```

The bridge hook — **port verbatim from the proven spike** (its source is the deleted route; this is the recorded copy):

```tsx
// apps/web/src/page-components/erp/svg-editor/useSvgEditorStore.ts (S4)
// The ONLY React seam: components subscribe to slices of the plain-TS store.
// Selector contract: pure, stable identity (module-level functions), returning
// primitives or references that live INSIDE the snapshot (never fresh objects).
export function useSvgEditorStore<T, S>(
  store: ExternalStore<T>,
  selector: (s: T) => S,
): S {
  const cache = useRef<{ snap: T | undefined; value: S | undefined }>({
    snap: undefined,
    value: undefined,
  });
  const getSnapshot = useCallback(() => {
    const snap = store.getSnapshot();
    const cached = cache.current;
    if (cached.snap === snap && cached.value !== undefined) return cached.value;
    const value = selector(snap);          // memoized per snapshot reference —
    cache.current = { snap, value };       // the fix for the classic uncached-loop
    return value;
  }, [store, selector]);
  const getServerSnapshot = useCallback(
    () => selector(store.getServerSnapshot()),   // deterministic SSR/hydration (§1.2)
    [store, selector],
  );
  return useSyncExternalStore(store.subscribe, getSnapshot, getServerSnapshot);
}
```

Rules recorded with it: (1) stores are **factories per editor instance** (`useState(() => createEditorStore())`), never module singletons — server requests must not share state, and the pinned server snapshot then equals the deterministic initial document; (2) selectors are module-level pure functions; object-returning selectors are safe because the memo cache keys on the snapshot reference (a selector rebuilding objects re-renders per commit — bounded, never looping; a semantic-equality guard (`isEqual`) is a recorded refinement, not v1); (3) **render bodies stay pure** — the spike's hydration lesson (§1.2 lesson 2): no side effects, no counters, no `Date.now()` in render.

### 3.5 The tool system (the extensibility seam — operator instruction #1)

```ts
// tools/registry.ts (S2)
interface ToolPointerEvent { x: number; y: number; button: number; shift: boolean; alt: boolean } // USER space — SvgCanvas converts
interface ToolContext {
  getState(): EditorState;                        // via store.getSnapshot() at event time
  dispatch(cmd: EditorCommand): void;             // commands ONLY — tools never call store.set
  select(ids: readonly string[]): void;
  setTool(id: string): void;
  geometry: typeof Geometry;                      // the pure helpers (§3.3)
}
interface Tool {
  readonly id: string;
  readonly cursor: string;                        // CSS cursor hint for the canvas
  onPointerDown?(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerMove?(e: ToolPointerEvent, ctx: ToolContext): void;
  onPointerUp?(e: ToolPointerEvent, ctx: ToolContext): void;
  onKeyDown?(key: string, ctx: ToolContext): boolean;  // optional per-tool keys; true = handled
}
class ToolRegistry {
  register(tool: Tool): () => void;               // returns unregister — plugins compose
  get(id: string): Tool | undefined;
  list(): readonly Tool[];                        // toolbar renders from this (no hardcoded tool list in UI)
}
createDefaultToolRegistry(): ToolRegistry         // select + rect + ellipse + line
```

- **A new tool is one `registry.register({...})` call** — zero core changes: no switch statements, no UI edits (the toolbar maps `registry.list()`), no store changes. That is the extensibility bar, made structural.
- Tools are plain-TS objects/closures holding their own gesture state (drag origin, in-flight draft shape id, original matrix) — **testable offline** with synthetic `ToolPointerEvent`s against a real store (S2 tests assert dispatched commands and resulting state, no DOM).
- **v1 tool behaviors (recorded):** `select` — pointerdown hit-tests handles of the current selection first, then `topmostAt` shapes; drag-on-shape composes translate into the shape's matrix (a live `transform-shape` command per move); drag-on-handle composes scale (anchor = opposite corner/edge) or rotate (angle from shape center to pointer, Shift snaps 15°); pointerdown on empty canvas deselects. `rect`/`ellipse`/`line` — pointerdown seeds a draft shape at the origin, pointermove resizes it (live geometry updates; Shift constrains square/circle/axis-locked line), pointerup commits (`add-shape`) and **stays on the tool** for repeated drawing (recorded; auto-switch-to-select rejected as surprising). Draft in-flight state lives in the tool; committed shapes go through commands → undoable uniformly.
- Selection overlay (handles) is **renderer-owned chrome**, not model state: `geometry.handlePositions(shape)` is the single source for both drawing (renderer) and hit-testing (tools) — one pure function, no divergence.

### 3.6 Commands + undo/redo (`commands.ts` — S1)

```ts
type EditorCommand =
  | { type: "add-shape"; shape: Shape }
  | { type: "update-shape-geometry"; id: string; geometry: Partial<RectShape | EllipseShape | LineShape> }
  | { type: "transform-shape"; id: string; matrix: Matrix6 }
  | { type: "set-style"; ids: readonly string[]; patch: Partial<Style> }
  | { type: "delete-shapes"; ids: readonly string[] }
  | { type: "set-canvas-size"; width: number; height: number };
```

- **Pure reducers** (`applyCommand(doc, cmd) → doc`) — the undoable unit; unit-tested without any store.
- **Undo = document snapshots:** the bus pushes the previous `EditorDocument` (immutable updates + structural sharing keep snapshots cheap) onto an undo stack (cap 100, recorded) per dispatched command; `undo()` pops → restores the document → prunes selection to surviving ids → updates `canUndo/canRedo`. Redo mirrors. Stacks live in the bus, **outside** the snapshot (the snapshot stays plain data; flags ride in `EditorState` so UI reacts through the bridge).
- **Not undoable (recorded):** selection changes, tool switches — view-level, not document-level; matching every mainstream editor's behavior and keeping the stack honest.
- Gesture traffic (pointermove) dispatches per-move commands → one undo entry per *gesture* would be nicer; v1 records the simpler truth (per-commit entries, cap protects memory) with the refinement seam named: a `transient: true` command flag that merges into the last entry. Speed priority: per-move commits measured fine at document scale (§3.7).

### 3.7 Render driver + canvas component (S5, apps/web)

```ts
// renderer.ts — the SVG.js driver (the ONLY svg.js consumer)
createRenderer(svgEl: SVGSVGElement) → {
  sync(state: EditorState): void;   // idempotent: state → DOM (the purity rule, §1.2 lesson 2)
  syncOverlay(state: EditorState): void;  // selection handles in <g data-editor-overlay>
  destroy(): void;
}
```

- Keyed reconciliation: `Map<shapeId, svg.js element>`; new → factory per kind + `data-id`; changed → `attr()` (base geometry + style) + `matrix()`/`untransform()` (transform); gone → `remove()`. **Ban-list enforced (§1.3):** no `move`/`center`/bbox-defaults/`screenCTM`/`dmove` — attribute-level writes only, which is what makes the driver jsdom-testable and layout-independent.
- **Ownership split on the `<svg>` element (recorded — subtle but load-bearing):** React renders the `<svg>` node itself with its attributes (`width`/`height`/`viewBox` bound to canvas state via the bridge) and **no children**; the renderer owns **children only** (+ the overlay `<g>`). Server HTML, hydration and client renders of the element itself are therefore pure React (deterministic, spike-proven pattern), and svg.js never fights React over the same attributes.
- `SvgCanvas.tsx`: mounts the `<svg>`, creates store+renderer per editor instance, wires pointer events → `getScreenCTM().inverse()` (DOMPoint; tests inject the CTM) → user-space `ToolPointerEvent` → active tool via the registry; sets `style.cursor` from `tool.cursor`; keyboard events route to shortcuts → tool `onKeyDown` → global bindings (§2 #13).
- **Performance seam (recorded):** commits are synchronous per event; React 18+ automatic batching coalesces renders. If drag profiling ever shows jank, the fix is rAF-coalescing inside the command bus (the single mutation entry point) — a contained change, no architecture impact. v1 ships without it (speed priority = simplicity now, measurable later).

## 4. Data / serialization

### 4.1 Output format (`serialize.ts` — S3): plain SVG, no editor metadata

```
<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
  <rect x=".." y=".." width=".." height=".." fill=".." stroke=".." stroke-width=".." transform="matrix(a b c d e f)"/>
  <ellipse cx=".." cy=".." rx=".." ry=".." .../>
  <line x1=".." y1=".." x2=".." y2=".." .../>   (document order = z-order)
</svg>
```

- Pure string construction (no DOM, no svg.js): numbers rounded to 3 decimals; `null` → `"none"`; identity transform → attribute omitted; `viewBox` mirrors canvas size 1:1 (user units = px — the simplest honest semantics for a v1 canvas-size setting; recorded).
- **No internal metadata in the output** — model ids are session-local and re-assigned on import; the file is maximum-compatible plain SVG (opens in any viewer/editor). Download: `serializeDocument` → `Blob(["image/svg+xml"])` → `URL.createObjectURL` → programmatic `<a download>` click → revoke. Filename: source basename + `-edited.svg`, else `drawing.svg` (recorded).
- Not `outerHTML` of the live canvas: svg.js injects `xmlns`/`version`/xlink extras and the overlay group lives in the DOM (§1.3 probe) — the serializer is the single output authority.
- The same function serves future PNG export (#20) and any server-side rendering — it is DOM-free by construction.

### 4.2 Input format (`parse.ts` — S3): supported subset, honest skips

`parseSvgDocument(text, { DOMParser })` — the **DOMParser is injected** (browser: `window.DOMParser`; tests: jsdom's — the package stays DOM-free at module scope while testing against a real parser). Rules (recorded):

- Root `width`/`height`/`viewBox` → canvas size (fallback: 800×600 default; recorded).
- Imported kinds: `rect`, `circle` (→ ellipse, rx=ry), `ellipse`, `line`. Geometry from attributes; `fill`/`stroke`/`stroke-width` from presentation attributes and inline `style` declarations (only these three properties — recorded); `transform="matrix(...)"` → the shape's `Matrix6`; **any other transform syntax or element kind (`path`, `text`, `g`, `image`, `polygon`, `polyline`, `use`, `defs`…) → the shape is SKIPPED and counted** → toast "N elements skipped (unsupported in v1)" (#28).
- Ids assigned fresh per import (`s1, s2, …` per editor instance — deterministic, collision-free within a document).
- Malformed/empty/no-supported-shapes input → typed `ParseError` → error toast (i18n), document untouched.
- Round-trip guarantee (test-pinned): serialize(parse(serialize(doc))) ≡ doc for supported subsets.

## 5. GUI direction

### 5.1 Route + navigation

- **Route:** `apps/web/src/routes/erp/svg-editor.tsx` — `createFileRoute("/erp/svg-editor")` + `beforeLoad: requireEmployee()` + redirect (the `calendar.tsx` precedent verbatim). Path proposal per the stage brief; the editor is an authenticated ERP screen like every `/erp/*` page.
- **Navigation entry:** `navigationData.tsx` — `svgEditor: { label: "Edytor SVG" (hardcoded Polish per that file's convention), Icon: IconPaint, href: "/erp/svg-editor", entryName: "svg-editor", gradient: { from: "#0B7285", to: "#66A80F", deg: 105 } }` (non-debug, always visible like chat; gradient picked from the existing family, non-colliding). Icon names verified against `@tabler/icons-react` 3.60: `IconPaint`, `IconMouse`, `IconSquare`, `IconCircle`, `IconLine`, `IconArrowBackUp`/`IconArrowForwardUp` (undo/redo — `IconUndo`/`IconRedo` do NOT exist in 3.60), `IconFilePlus`, `IconFileUpload`, `IconDownload`.

### 5.2 Layout + components (app-local `@/components/ui` only — NOT `@bluevoid/ui`)

```
┌ Toolbar ───────────────────────────────────────────────────────────────┐
│ [select][rect][ellipse][line] │ [undo][redo] │ [new][open][download]  │
├ Canvas area (scroll/center) ──────────────────────┬ Properties panel ──┤
│   <svg> — renderer-owned children, React-owned    │ SELECTION (when ≥1):│
│   attrs; overlay <g> for handles                  │   fill [picker|hex| │
│                                                   │   none] stroke …    │
│                                                   │   width [slider]    │
│                                                   │ CANVAS (always):    │
│                                                   │   w/h [inputs] +    │
│                                                   │   preset [select]   │
└───────────────────────────────────────────────────┴─────────────────────┘
```

- Height `h-[calc(100vh-3.5rem)]` (chat/calendar pattern); desktop-first, properties panel stacks below the canvas under `lg` via plain Tailwind variants (no Sheet/mobile swap needed for a drawing surface — recorded).
- **Toolbar:** `Button` (ghost/outline variants) with `aria-pressed` on the active tool + accessible names; the tool list renders from `registry.list()` (§3.5) — UI never hardcodes tools. Undo/redo disabled from `canUndo/canRedo`.
- **Canvas size setting:** `Input` (type number, min/max bounds recorded: 16–8192 px) for width/height + `Select` presets (800×600, 1280×720, 1920×1080, 794×1123 ≈ A4@96dpi — recorded) dispatching `set-canvas-size`.
- **Fill/stroke:** the ColorPicker kit in its `EditableColor.tsx` composition — `Popover` + `ColorArea` + `HueSlider` + `InputColor` (hex) + a "none" toggle button; **alpha slider excluded in v1** (opacity deferred, #24); tinycolor2 HSVA→hex conversion at the store boundary (the kit's existing pattern). Stroke width: `Slider` (0–24, step 1) + numeric `Input`.
- **Empty state:** no document loaded → canvas with the default size + hint text (i18n) — toolbar fully functional (draw without opening anything).
- **Toasts:** sonner (already in the `/erp` layout) for parse errors, skip counts, download failures. No confirmation toasts (download is self-evident).
- Component-source rationale: identical to the email plan §4.3 — the app imports no `@bluevoid/ui`; adopting it here would split the repo into two component dialects for one feature. The 6.5 sweep reconciles app-local vs library repo-wide later; the editor sits in `page-components/erp/svg-editor/` where the sweep looks (§8.10).

### 5.3 i18n (en + pl)

New nested `svgEditor` namespace in `packages/i18n/src/locales/{en,pl}.json` (chat precedent; parity test enforces structure). Keys (v1, exact): `title`, `tools.select`, `tools.rect`, `tools.ellipse`, `tools.line`, `actions.new`, `actions.open`, `actions.download`, `actions.undo`, `actions.redo`, `actions.delete`, `canvas.width`, `canvas.height`, `canvas.preset`, `canvas.presets.{a,b,c,d}` (labels), `properties.fill`, `properties.stroke`, `properties.strokeWidth`, `properties.none`, `properties.selection`, `empty.hint`, `errors.invalidSvg`, `errors.skipped` (with `{count}`), `a11y.canvas`, `a11y.selectionAnnounce` (template). Both languages ship in the same commit as the UI that uses them.

### 5.4 A11y + responsive (recorded scope)

Toolbar buttons: accessible name + tooltip + `aria-pressed`; roving not needed (few, always-visible buttons). Canvas: `tabIndex=0` + `aria-label` (i18n) so keyboard users can focus the surface; arrow-nudge makes the selection operable without a mouse; an `aria-live="polite"` region announces selection changes (shape kind + size, from `a11y.selectionAnnounce`) and tool switches. Properties controls: `Label` + `htmlFor`; the hex input is the accessible fallback path for the color popovers. Focus traps: none needed (no v1 dialogs). Full screen-reader shape manipulation is out of v1 scope — recorded as a follow-up with the seams named (geometry + commands are already UI-agnostic). Responsive: §5.2 stacking only.

## 6. Test strategy

- **Core (package, node env, fully offline):** store semantics (10 tests — seeded, §1.2); model reducers (add/update/delete/canvas/style, immutability); geometry (matrix mul/inverse/apply, per-kind containment, line-distance grab, handle positions/hit, topmost ordering — numeric assertions); commands + undo/redo (stack semantics, cap, selection pruning on undo, non-undoable actions); tools (synthetic `ToolPointerEvent`s against a REAL store: select-drag composes translate, handle-drag composes scale/rotate, creation gestures commit `add-shape`, Shift constraints); serializer (string snapshots, rounding, none/identity handling, round-trip vs parser); parser (jsdom's DOMParser injected: supported subset, circle→ellipse, matrix transform import, skip counting, malformed → ParseError).
- **apps/web (S4 adds the first app-level runner: vitest + jsdom + @testing-library/react — the pattern every feature package already uses; `packages/ui` is the jsdom precedent):** bridge hook tests (`renderHook`: memoization — repeated reads with unchanged snapshot return identical references; server snapshot path; object selectors); renderer tests (jsdom + `registerWindow` + real svg.js 3.2.12: state→attributes per kind, keyed reconciliation add/update/remove, identity→`untransform`, overlay isolation, ban-list conformance by construction); shortcuts (synthetic events → store actions, typing-context guard).
- **Gating:** everything above runs offline in the battery (no DB, no network, no IMAP — the program has no server surface at all). GUI stages add dev-server evidence + screenshots per `/home/tyfon/ERP_ARTIFACTS/INSTRUCTIONS.md` (`step6-svg-editor-*-final.png`) and a hydration probe of the route reusing the spike probe pattern (§1.2 scripts).
- **Battery discipline:** unchanged — Node 22 via nvm, `packages/db` dist rebuilt first (landmine), baseline 563 pass + 52 skip grows by the new packages' tests (this stage: +10 → 573 expected).

## 7. Implementation staging

S0 landed in this stage; S1…S9 are sequential, one per concern (the operator's standing email-plan pattern), each ending battery-green offline + committed + pushed to `new_2026`. Suggested commit splits inside stages are recorded; the orchestrator may dispatch in order without re-deriving anything.

| # | Stage | Scope | Key files | Proof | Depends | Suggested commits |
|---|---|---|---|---|---|---|
| **S0** | **Spike + plan + foundation (DONE — this stage)** | Sync-path proof (dev+prod probes), `features/svg-editor` seed (`external-store.ts` + 10 tests), svg.js 3.2.12 installed, plan doc, TODO 6.8 (unchecked), spike route removed + routeTree restored | `features/svg-editor/*`, `apps/web/package.json`, `pnpm-lock.yaml`, `docs/svg-editor-plan.md`, `TODO.md` | probes PASS (§1.2), package tests 10/10, battery green (§9) | — | spike/proof · plan doc · TODO entry |
| S1 | Model + geometry + commands/undo | `model.ts`, `geometry.ts`, `commands.ts` + `createEditorStore` facade; undo/redo stacks; reducers | `features/svg-editor/src/{model,geometry,commands}.ts` + tests | unit tests (pure, offline); reducer/undo matrix | S0 | model+geometry · commands+undo |
| S2 | Tool system | `tools/registry.ts` + select/rect/circle/line tools; gesture state machines; Shift constraints | `features/svg-editor/src/tools/*` + tests | synthetic-event tests against a real store (no DOM); registry open/close test | S1 | registry+select · create-tools |
| S3 | Serialization + parsing | `serialize.ts`, `parse.ts` (injected DOMParser); round-trip guarantee | `features/svg-editor/src/{serialize,parse}.ts` + tests | string-snapshot tests; jsdom parser tests; round-trip test | S1 | serialize · parse |
| S4 | App test runner + bridge hook | vitest+jsdom+@testing-library/react setup for apps/web; `useSvgEditorStore.ts` (§3.4 verbatim) + hook tests | `apps/web/vitest.config.ts`, `apps/web/package.json`, `page-components/erp/svg-editor/useSvgEditorStore.ts` + tests | hook tests: caching discipline, server snapshot, memoized object selectors | S0 | infra · hook+tests |
| S5 | Renderer + canvas | `renderer.ts` (SVG.js driver, ban-list §3.7), `SvgCanvas.tsx` (pointer plumbing, CTM injection seam), overlay handles | `page-components/erp/svg-editor/{renderer,SvgCanvas}.tsx` + jsdom tests | renderer DOM tests (attribute-level, offline); manual dev-run: draw + select + transform with a bare harness | S1,S2,S4 | renderer+tests · canvas |
| S6 | Route + layout + toolbar + canvas setting + nav + i18n-1 | `routes/erp/svg-editor.tsx` (requireEmployee), page shell, `Toolbar.tsx` (from `registry.list()`), canvas-size controls, navigationData entry, `svgEditor` i18n batch 1 | route + `page-components/erp/svg-editor/*`, `navigationData.tsx`, locales | gated route renders; tools switch; canvas resizes; nav entry; hydration probe clean; screenshots `step6-svg-editor-shell-final.png` | S5 | route+shell · nav+i18n |
| S7 | Properties panel | fill/stroke (ColorPicker-kit popover + hex + none), stroke width slider/number, selection readout; live canvas updates | `page-components/erp/svg-editor/PropertiesPanel.tsx` + i18n | select→restyle→canvas reflects; none-toggles serialize as `fill="none"` (verify via download); screenshots | S6 | panel+tests |
| S8 | File I/O + shortcuts + a11y + i18n-2 + responsive | `file-io.ts` (open via input/parse, download via serializer+Blob), `shortcuts.ts` (§2 #13), aria-live region, focus/labels pass, mobile stacking, i18n batch 2 | `page-components/erp/svg-editor/{file-io,shortcuts}.ts` + tests | open→edit→download→re-open round trip (recorded in commit); shortcut matrix test; screenshots `step6-svg-editor-final.png` | S3,S7 | file-io · shortcuts+a11y |
| S9 | Closeout | full-program e2e evidence pass, doc touch-ups, **check TODO 6.8**, stage report | report + `TODO.md` | battery green; round-trip evidence; 6.8 checked | all | docs |

**Ordering rationale:** S1–S3 are pure-core stages (provable without any UI — the speed priority: the risky logic lands behind tests first); S4 stands up the app-side test infrastructure once, before the first DOM-level stage; S5 isolates the SVG.js integration (the only library-coupled stage) behind jsdom tests + a bare harness; S6–S8 are product surface over proven pieces (route/layout, then properties, then I/O+polish), mirroring the email plan's API-before-GUI ordering; S9 is the closeout that checks 6.8. Merge allowance: S1+S2 and S3→S8 may merge under budget pressure; **no stage may cross the core→UI boundary in the other direction**.

## 8. Risks and defaults (recorded — nothing blocks an implementer)

| # | Risk / question | Default decision |
|---|---|---|
| 1 | svg.js is single-maintainer OSS (facts §1.3: active, but a bus factor) | Operator's choice binding; the renderer seam (§3.7) makes the library swappable behind one file; version pinned exact (3.2.12) in apps/web; legacy root's 3.2.4 untouched. |
| 2 | svg.js positional sugar bakes base attributes (probed §1.3) | Renderer ban-list (§3.7) + tests; geometry never delegated to svg.js. |
| 3 | bbox/getScreenCTM absent headless (probed) | Pure-TS geometry with injected CTM (§3.3/§3.7); jsdom tests are the standing proof the ban-list holds. |
| 4 | Multi-render around hydration in dev (spike-observed §1.2 lesson 2) | Render-purity rule (§3.4 rule 3); renderer is idempotent `sync(state)`; S6 runs the hydration probe on the real route. |
| 5 | routeTree churn (spike-observed §1.2) | After any route add/remove: `git diff routeTree.gen.ts` and keep the Start-plugin tail; `tsr generate` alone drops it — restore from git when the route set is unchanged (as S0 did). |
| 6 | packages/db stale-dist landmine | Unchanged battery convention (db build first). The editor touches no DB — zero migration/schema risk by construction. |
| 7 | ColorPicker alpha vs deferred opacity (#24) | v1 color UI excludes the alpha slider; tinycolor2 converts at the boundary; adding opacity later touches `Style` + serializer + panel only. |
| 8 | Import fidelity (skipped elements/transforms, #28) | Counted skip-toast (honest, visible); parser seam is additive (shape union + registry). |
| 9 | Gesture performance at pointermove cadence | Per-move commits + React batching; rAF-coalescing seam named in the bus (§3.7); measure in S5 manual run, act only if janky. |
| 10 | 6.5 sweep / 6.6 guide composition | Editor uses app-local primitives + `page-components/erp/svg-editor/` layout (email-plan §4.3 doctrine) → the sweep treats it like every page; the 6.6 guide (written last) describes exactly this doc's surface: route, toolbar, panel, shortcuts, download flow. |
| 11 | "Simple" drifting during implementation | §2's v1 line is the contract; anything not listed there is DEFERRED/REJECTED and needs a new operator decision, not implementer discretion. |

## 9. Verification of this planning stage

- **Sync-path proof:** dev probe **16/16 PASS** (`/tmp/opencode/step68-spike-probe.mjs --env=dev` → `step68-spike-dev.json`), production probe **13/13 PASS** (`--env=prod` → `step68-spike-prod.json`); commands in §1.2. Bar held: zero hydration mismatches (dev + prod bundle), zero unexplained console errors — the step6-verify-pages baseline.
- **SVG.js facts:** jsdom battery 20/22 (`/tmp/opencode/svgjs-jsdom/research.mjs`; the 2 fails are the recorded getBBox bans), bundle sizes + maintenance data measured from the installed 3.2.12 and npm/GitHub APIs (§1.3), API surface cited against the installed d.ts.
- **Seeded foundation:** `pnpm --filter @bluevoid/svg-editor test` → 10/10; lint + typecheck clean.
- **Battery (Node 22.24.0 via nvm, pnpm 12.30.1):** `pnpm --filter @bluevoid/db build` → typecheck → lint → test → build, all green at this head; test count 563+52 baseline **plus the 10 new store tests** (final numbers in the stage report).
- **Tree hygiene:** spike route removed; `routeTree.gen.ts` byte-identical to its committed state; the only repo changes are the seeded package, the two dependency lines (`@svgdotjs/svg.js`, `@bluevoid/svg-editor` in apps/web) + lockfile, this doc, and TODO 6.8 (unchecked).
- Committed and pushed to `new_2026` per the workflow rule; commit messages record the decisions (§10) since the operator is asleep.

## 10. Decision log (for commit messages and future readers)

1. **Sync path PROVEN and adopted** — `useSyncExternalStore` over a plain-TS version-cached store is the only React seam; spike evidence dev+prod (§1.2). The operator's "useExternalStore" naming is recorded once as this API.
2. **Model-first source of truth**; SVG.js is a render driver behind a ban-listed attribute-only seam (§3.2, §3.7) — trade-off table recorded; the spike + jsdom battery support it (§1.2, §1.3).
3. **`@svgdotjs/svg.js` 3.2.12 installed in apps/web** (current v3, operator-binding); maintenance facts recorded; no blocking flaw; no substitution.
4. **Geometry/hit-testing/transform math are pure TS** in the core (`Matrix6`, injected CTM) — headless-testable, layout-independent, driver-swappable (§3.3).
5. **Tool registry is the extensibility seam**: register/get/list; toolbar renders from the registry; new tools touch zero core code (§3.5).
6. **Commands are the only mutation path**; undo/redo = document snapshots (cap 100), document-level ops only; selection/tool changes not undoable (§3.6). IN per adjudication #12.
7. **Shape representation**: base geometry + affine `Matrix6` per shape (SVG-native, rotation-preserving, serializes to `transform="matrix(...)"`) (§3.3).
8. **Output is plain SVG with no editor metadata**; download via the pure serializer (not `outerHTML`); input parses a supported subset with counted skips (§4).
9. **Ownership split on the `<svg>` node**: React owns the element + its attributes; the renderer owns children + overlay (§3.7) — hydration-safe by the spike's pattern.
10. **Render purity is a hard rule** (spike lesson: dev multi-render around hydration broke a render-phase counter) (§1.2, §3.4).
11. **Stores are per-instance factories**, never module singletons (SSR request hygiene + pinned server snapshot) (§3.4).
12. **Placement**: `features/svg-editor` pure package + apps/web UI glue + `/erp/svg-editor` route (requireEmployee) + nav entry — the chat/email ownership pattern, zero server surface (§5.1).
13. **Adjudications: 13 IN / 12 DEFERRED / 4 REJECTED** over 29 rows; the v1 "simple" line is written down verbatim (§2) and is the contract against drift (§8.11).
14. **Staging S0…S9** (S0 done here; spike kept as the store seed + durable tests, route deleted, routeTree restored) (§7); merge allowances and the no-crossing rule recorded.
15. **TODO 6.8 added unchecked** — it closes only at S9 closeout when the whole program lands.