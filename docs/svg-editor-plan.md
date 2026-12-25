# Step 6 — SVG editor program plan (TODO 6.8)

> **Status:** plan complete + sync-path proof landed (stage P); **P2 scope revision landed** (operator decision 2026-12-24 — 10 adjudication rows flipped DEFERRED→IN with concrete designs in §2.1, staging restaged S0–S12). 2026-12-24, branch `new_2026`, base HEAD `eb54b3ed`.
> **S12 closeout (2026-12-25):** program verified end-to-end (battery 1186 pass + 52 skip; real-Chromium acceptance run), TODO 6.8 checked; the four plan-doc FACTUAL corrections recorded in stage commit bodies (S1 §3.6 patch type, S2 zoom formula + `pathWorldBox` placement, S4 §4.2 round-trip wording, S11 §3.7 shortcut-chain order) are folded into this doc below, each attributed to the stage that found it.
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
| Scope v1 | Local-file in, local-file out: open `.svg` (full primitive fidelity) or new canvas → draw rect/ellipse/line → **multi-select** → move/scale/rotate → restyle fill/stroke/width **+ opacity** → resize canvas → **zoom/pan, snap+grid, layers/z-order, numeric geometry fields** → undo/redo → **autosave draft** → download edited `.svg`. Path/polyline/polygon import with full fidelity and shape-level editing (vertex editing deferred with a named seam, §2.1.8). **23 IN / 1 DEFERRED / 5 REJECTED** adjudications (§2, P2 revision). |
| Placement | `features/svg-editor` package (`@bluevoid/svg-editor`, pure core, zero runtime deps) + `apps/web` UI under `page-components/erp/svg-editor/` + route `/erp/svg-editor` (requireEmployee) — the chat/email ownership pattern (feature owns logic, app owns UI glue) with no schema/router (no server surface). |
| Components | App-local `@/components/ui` primitives (Select, Input, Slider, Popover, Button, Label…) + the existing ColorPicker parts (Popover+ColorArea+HueSlider+InputColor pattern, `EditableColor.tsx` precedent) — NOT `@bluevoid/ui`; the 6.5 sweep reconciles later (§5.2). |
| Staging | S0 (done — stage P) + S1…S12, one per concern, each battery-green offline (§7; P2 restaging absorbs the §2.1 additions in dependency order). |

Rejected alternatives (reasoning in §3/§4): SVG-DOM-as-source-of-truth (svg.js-first), a React-context/state-library store, module-singleton stores, svg.js positional sugar (`move`/`center`) in the renderer, `outerHTML` as the download format, `@svgdotjs/svg.select.js` for selection in v1, `@svgdotjs/svg.panzoom.js` — zoom/pan is IN since the P2 revision but implemented purely in viewBox + pure geometry (§2.1.1), not via the plugin (hit-testing stays user-space by construction).

## 1. Evidence

### 1.1 What exists today

- **svg.js history:** the legacy root pins `@svgdotjs/svg.js: 3.2.4` (`package.json:59`); the step-3 audit adjudicated it *not needed* — its only legacy consumer chain is dead code, commented out in the legacy order page (`TODO.md:59`). So this program is svg.js's **first live consumer** in the new app; nothing legacy constrains its use. This stage installs the current v3 (`3.2.12`) in `apps/web` (`apps/web/package.json`, deps).
- **App-local component inventory (surveyed, `apps/web/src/components/ui/`):** `Select`, `Slider`, `Input`, `Label`, `Button`, `Popover`, `Toggle`, `Tabs`, `ScrollArea`, `Tooltip`/`SimpleTooltip`, `Command`, `Dialog`, `Sheet`, `Card`, `Separator`, plus the custom **ColorPicker kit** (`ColorPicker/useColor.tsx` — tinycolor2 HSVA state; `InputColor.tsx`, `ColorArea.tsx`, `HueSlider.tsx`, `AlphaSlider.tsx`, `ColorSwatches.tsx`, `colors.json`). Composition precedent: `page-components`… `components/editable/EditableColor.tsx:1-70` (Popover + InputColor + useColor + swatch names). Everything the editor UI needs already exists locally — no new primitives.
- **Route convention:** `routes/erp/calendar.tsx` — `createFileRoute("/erp/calendar")` + `beforeLoad: requireEmployee()` + redirect on gate failure + page body in `page-components/erp/calendar/`. The editor route copies this shape.
- **Navigation convention:** `components/layout/Navigation/navigationData.tsx` — entries with hardcoded Polish `label`, `Icon` (tabler), `href`, `entryName` (matched against `pathname.split("/")[2]`), `gradient`; `debug: true` hides from the rail. New visible entries follow chat's shape (`navigationData.tsx:70-77`).
- **Toasts:** sonner `Toaster` mounted in the `/erp` layout (`routes/erp.tsx`) — editor toasts need no new wiring.
- **Test landscape:** every feature/package has vitest (`features/chat/package.json` — vitest 5.1.2, `biome lint src`, `tsconfig.build.json` excluding tests from emit); `packages/ui` runs a jsdom environment (`vitest.config.ts`). **`apps/web` has NO test script today** (its `package.json` scripts: dev/build/lint/typecheck only — recorded in the step-4 design §8 stage C); S5 adds the first app-level runner, scoped to the editor surface (§6).
- **Hydration baseline:** `/home/tyfon/ERP_ARTIFACTS/step6-verify-pages-report.md` — 0 production hydration mismatches app-wide; dev-only Radix/devtools artifacts documented and adjudicated there. The spike and every GUI stage hold to that bar.
- **Feature-package pattern:** `features/chat/package.json` + `pnpm-workspace.yaml` (`features/*` glob; "packages are consumed as source via their exports, never as build artifacts"). The new package follows it exactly — with **zero runtime dependencies** (no schema, no router: the editor has no server surface at all).

### 1.2 MANDATORY PROOF — the sync path (operator suggestion #3): **PROVEN**

A working spike ran the exact suggested architecture inside THIS app (TanStack Start, SSR + hydration): a plain-TS module with zero React imports holding editor-like state, mutated from **non-React handlers** (a `setInterval` timer and a raw `addEventListener("pointermove")` DOM listener), with React components subscribing via `useSyncExternalStore` + selector-based subscriptions.

**What was built (and what remains):**

- **Kept (durable):** `features/svg-editor` package with `src/external-store.ts` — the version-cached store the editor is built on — and `src/external-store.test.ts` (10 tests, all green offline): snapshot identity caching, one-new-reference-per-commit, no-op-set guard, subscribe/notify/unsubscribe (incl. mid-notify unsubscribe), instance independence, **pinned server snapshot** (creation-time state immune to client commits — the SSR/hydration determinism guarantee), factory-per-instance semantics.
- **Deleted (throwaway, per the stage brief):** the spike route `apps/web/src/routes/svg-editor-spike.tsx` (fixed readouts + timer/DOM-listener mutations + a DEV-only "naive" component demonstrating the pitfall). `routeTree.gen.ts` restored to its committed state. Landmine refinement recorded: bare `pnpm --filter @bluevoid/web generate-routes` (`tsr generate`) **drops the trailing `declare module "@tanstack/react-start"` block** the Start plugin appends during vite runs — after any route add/remove, verify the diff and `git checkout` the tree if the route set is unchanged (as here).
- **Recorded in this doc so nothing is lost with the route:** the bridge hook implementation (§3.4 — port it verbatim in S5) and both failure-mode lessons (§3.4, §8.4).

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

1. **Snapshot-caching discipline is load-bearing** — the store caches one reference per version; the bridge memoizes selector output per snapshot reference (§3.4). Both halves are required; the store test pins the first, the hook tests (S5) will pin the second.
2. **Render purity is not optional in this stack** — the first spike run produced a REAL hydration mismatch (server text "1" vs client "2") from a ref counter incremented in the render body: client components can render more than once around hydration in dev (server renders once). Fixed by counting in an effect and patching the DOM (never in render). Rule recorded for all editor code: **render bodies stay pure; side effects live in effects/commands; the renderer is an idempotent `sync(state)`** (§8.4).

### 1.3 SVG.js research (`@svgdotjs/svg.js` 3.2.12 — installed, probed)

**Maintenance status (recorded facts, 2026-12-24):** latest v3 = **3.2.12** (npm registry `time.modified` 2026-12-21); **1,124,616 weekly downloads** (api.npmjs.org, 2026-12-16..22); GitHub `svgdotjs/svg.js`: 12,010 stars, **2 open issues**, pushed 2026-12-21, not archived; **MIT** (`package.json:70`). The unscoped `svg.js` name is the legacy 2.x line (latest 2.7.1, published 2022-11-23 — effectively EOL); the scoped v3 package is the maintained one and the one installed. Single-maintainer OSS risk recorded (§8.1) — mitigated architecturally by the render-driver seam (§3.2), not by substituting libraries (the operator's choice is binding; **no blocking flaw found**).

**Bundle size (measured on the installed 3.2.12 dist):** `dist/svg.min.js` 93,684 B raw / **30,035 B gzip**; `dist/svg.esm.js` 180,142 B raw / 42,120 B gzip (full ESM bundle; the library is near-monolithic in practice). The app's real added weight is measured in S6 (renderer stage); nothing in svg.js is currently in any shipped bundle (verified: zero `svgdotjs` strings in `dist/client/assets` after the spike build).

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
| 1 | Open local `.svg` (File API, no upload) | **IN** | Operator: local-files-only workflow; parser §4.2 (full primitive fidelity since P2, remaining skips counted). |
| 2 | Download edited SVG | **IN** | Operator's core requirement; pure serializer §4.1 → Blob → object URL. |
| 3 | Canvas size setting | **IN** | Operator: "settings with an option to change canvas size" — width/height inputs + presets (§5.3); maps to svg width/height/viewBox. |
| 4 | Tool: select + move/scale/rotate | **IN** | Operator tool (1); selection box with 8 scale handles + rotate handle (§3.5). |
| 5 | Tool: rectangle | **IN** | Operator tool (2). |
| 6 | Tool: circle/ellipse | **IN** | Operator tool (3); one ellipse tool, Shift constrains to a perfect circle (cheap, expected). |
| 7 | Tool: line | **IN** | Operator tool (4). |
| 8 | Fill customization | **IN** | Color (Popover picker + hex input) + "none" (§5.3); ColorPicker kit precedent. |
| 9 | Stroke customization | **IN** | Color + "none" + stroke width (Slider) — "customize fill and stroke" read as color+width; opacity added by P2 (#24, §2.1.6). |
| 10 | Delete selected shape | **IN** | Any editor without delete is broken; Delete/Backspace + toolbar-free (keyboard; properties-panel button optional polish). |
| 11 | New / empty canvas | **IN** | Resets document to default canvas size; trivial over the command bus; the empty state needs an entry point. |
| 12 | Undo/redo | **IN** | The command bus (§3.6) is the mutation path anyway — the stacks are ~30 lines over it; an editor without undo is a user-hitting defect (accidental delete). v1-minimal: document mutations only (shapes/style/canvas), cap 100, Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y + toolbar buttons. No partial/selective undo, no history panel. |
| 13 | Keyboard shortcuts | **IN (minimal set)** | V/R/C/L tools, Delete, Escape (deselect/cancel gesture), arrows nudge selection 1 px (Shift 10 px), Ctrl+Z/Y undo-redo; **P2 adds zoom keys `+`/`-`/`0`** (§2.1.1). Scoped handler ignoring typing contexts (email-plan §4.6 pattern). Nothing beyond this set in v1. |
| 14 | Zoom / pan | **IN (P2)** | Operator decision 2026-12-24 (§2.1). Pure viewBox implementation (`EditorState.view`, wheel-to-cursor zoom, space-drag pan, `+`/`-`/`0` keys, reset control) — NOT `svg.panzoom.js`; CTM-injected hit-testing stays user-space and correct with zoom in the loop. Design: §2.1.1. |
| 15 | Snapping / alignment guides | **IN (P2)** | Operator decision 2026-12-24 (§2.1). Pure `snapping.ts` (edge/center comparison in world space, screen-constant tolerance), guides rendered in the overlay group, snap-aware select-tool move incl. multi-select union box. Design: §2.1.2. |
| 16 | Grid | **IN (P2)** | Operator decision 2026-12-24 (§2.1). `<pattern>`-filled overlay rect (O(1) DOM), toolbar toggle, view-state flag. Design: §2.1.2. |
| 17 | Multi-select | **IN (P2)** | Operator decision 2026-12-24 (§2.1). Selection was `readonly string[]` from day one — P2 adds the UI (shift-click toggle + marquee rubber-band), `transform-shapes` multi command, one-undo-entry-per-gesture via transient coalescing. Design: §2.1.3. |
| 18 | Text tool | **REJECTED (v1)** | Not among the operator's four families; SVG text (fonts, editing, tspans) is its own project. Shape-union + registry keep it additive later. |
| 19 | Image embedding | **REJECTED (v1)** | Not requested; `<image>` + data-URI serialization is an additive shape kind. (Also sidesteps external-URL SVG bloat/XSS-adjacent surface in v1.) |
| 20 | Export PNG | **DEFERRED** | serialize → `<img>` → canvas rasterize is a small additive helper over §4.1; no v1 dependency either way. |
| 21 | Autosave / localStorage persistence | **IN (P2)** | Operator decision 2026-12-24 (§2.1). Versioned draft envelope (schema field + migration chain + discard-on-unknown), debounced persist after document commits, restore-on-mount, clear-on-new; the deferred dirty-warning question is adjudicated MOOT with autosave (recorded in §2.1.4). |
| 22 | Object list / layers panel | **IN (P2)** | Operator decision 2026-12-24 (§2.1). Additive UI over `shapes` (reverse document order = top-first display), two-way click-to-select with the canvas. Design: §2.1.5. |
| 23 | Z-order commands (bring/send forward-backward) | **IN (P2)** | Operator decision 2026-12-24 (§2.1). One undoable `reorder-shapes` bus command (to-front/to-back/forward/backward); no drag-reorder in v1 (recorded boundary, §2.1.5). |
| 24 | Fill/stroke opacity | **IN (P2)** | Operator decision 2026-12-24 (§2.1). `Style.fillOpacity/strokeOpacity` (separate fields, not baked into rgba — recorded), `fill-opacity`/`stroke-opacity` serialization, the ColorPicker kit's existing AlphaSlider enters the v1 UI. Design: §2.1.6. |
| 25 | Numeric geometry fields (x/y/w/h inputs) | **IN (P2)** | Operator decision 2026-12-24 (§2.1). Properties-panel number inputs over `update-shape-geometry`, commit on Enter/blur (not per keystroke), clamp/validation recorded. Design: §2.1.7. |
| 26 | Rounded corners (rect `rx`) | **REJECTED (v1)** | Not requested; one optional `Style` field away later. |
| 27 | Server upload / sync / storage of documents | **REJECTED** | Operator: "works ONLY with local files for now". No schema, no router, no migration — the program has zero server surface. |
| 28 | Path/polyline editing + full import fidelity | **IN (P2, bounded)** | Operator decision 2026-12-24 (§2.1). Full import of `path`/`polygon`/`polyline` + every standard transform syntax + group flattening; lossless `d`-verbatim round-trip; paths are first-class shapes (select/move/scale/rotate/style/opacity/layer/z-order). **True node/vertex editing is DEFERRED with a named seam** — the boundary is recorded prominently in §2.1.8 so implementers neither silently expand nor shrink it. |
| 29 | `@svgdotjs/svg.select.js` (selection plugin) | **REJECTED (v1)** | Selection is model-space and hit-tested in pure TS (§3.5) — testable, undo-aware, and consistent with the model-first truth; the plugin is DOM-coupled selection state a second source of truth. Revisit only if handle UX demands its polish. |

**Counts (P2 revision): IN 23 · DEFERRED 1 · REJECTED 5** (29 adjudicated rows). Reconciliation note, recorded for honesty: the pre-P2 table actually held 13 IN / 11 DEFERRED / 5 REJECTED — the old "13 / 12 / 4" tally miscounted (it undercounted the five REJECTED rows and overcounted DEFERRED by one); the P2 revision corrects the tally and flips the ten operator-selected rows (#14, #15, #16, #17, #21, #22, #23, #24, #25, #28 — the operator's 8 items, with snapping+grid and layers+z-order each spanning two rows) to IN. The only DEFERRED row left is #20 (PNG export — the one deferred row the operator did NOT select); #18, #19, #26, #27, #29 stay REJECTED.

**What "simple" means concretely — the v1 line (P2 revision, supersedes the pre-P2 line):** open a local `.svg` (all primitive geometry kinds, full transform fidelity; text/image/use/defs content still skipped with a counted toast) or start a new canvas → draw rectangles/ellipses/lines → **select one or many (shift-click, marquee)** → move (with **snapping + alignment guides**, optional **grid**) / scale / rotate → change fill/stroke/stroke-width/**opacity** or type **numeric geometry** → reorder **z-order** via the **layers panel** → **zoom/pan** the view → resize the canvas → undo/redo (one entry per gesture) → **autosaved draft in localStorage** → nudge/delete via keyboard → **download the edited `.svg`**. One document per session. Path/polyline/polygon shapes: full import fidelity + shape-level editing; **vertex/node editing is out (§2.1.8 boundary)**. Everything above that line is either deferred with a named seam or rejected as out of the operator's stated scope.

### 2.1 P2 scope revision (operator decision 2026-12-24) — concrete designs

The operator reviewed the v1 feature list (stage-P plan + `/home/tyfon/ERP_ARTIFACTS/step6-svg-plan-report.md`) and decided, verbatim:

> **PULLED INTO v1 (were DEFERRED, now IN — 8 items):** 1. Zoom / pan · 2. Snapping / alignment guides + grid · 3. Multi-select (shift-click + marquee) · 4. Autosave / localStorage persistence · 5. Layers panel + z-order commands (bring/send forward/backward) · 6. Fill/stroke opacity · 7. Numeric geometry fields (x/y/w/h inputs) · 8. Path/polyline editing + full import fidelity
>
> **STAYS DEFERRED:** Export PNG (the only deferred row the operator did NOT select).
> **STAYS REJECTED:** text tool, image embedding, rect rx, server storage, svg.select.js plugin.

Per §8.11, a scope change needs exactly this kind of new operator decision — it is cited here, in §10 entry 16, and in every touched commit body. Each design below states: state shape · commands · pure-TS math location · UI components (app-local `@/components/ui` only) · tests · proof. **UI strings are hard-coded English** — no `@bluevoid/i18n` keys, no en/pl parity, no i18n test anywhere in this plan (second operator decision of 2026-12-24, §10 entry 17, verbatim there). Everything stays inside the §3 architecture: pure core, attribute-only renderer, commands as the only mutation path, no new bans violated.

#### 2.1.1 Zoom / pan (#14 → IN)

- **State shape:** the additive seam the plan already recorded becomes real: `EditorState.view = { zoom: number; panX: number; panY: number }`. Zoom clamped **[0.1, 8]** (recorded; generous both ways for a canvas editor), pan unbounded (the canvas may sit anywhere). `view` is **not undoable** (view-level, matching the §3.6 rule) and **not persisted** (autosave covers the document only — recorded; a stale zoom on a different file would be worse than a reset). Mutation goes through a facade method `commands.setView(patch: Partial<EditorViewState>)` — not an `EditorCommand` — so the undo stack stays document-honest.
- **Rendering:** React still owns the `<svg>` element (ownership split unchanged, §3.7): `viewBox` becomes `` `${panX} ${panY} ${canvas.width / zoom} ${canvas.height / zoom}` `` while `width`/`height` attributes stay at canvas size. The renderer's children/overlay sync is untouched — viewBox is a pure element-attribute change, so no svg.js API is involved and the ban-list is unaffected.
- **Hit-testing stays pure user-space — the load-bearing claim, verified with zoom in the loop:** `getScreenCTM()` **includes the viewBox transform** (it maps user space → screen space through every ancestor transform, viewBox included), so the existing `getScreenCTM().inverse()` injection in `SvgCanvas` keeps yielding document-space coordinates at any zoom/pan. No core code changes: `geometry.ts` is zoom-invariant by construction. Proof: S6 jsdom test injects a **synthetic zoomed CTM** (scale ≠ 1 + translate) and asserts tool coordinates land in document space; manual dev-run check recorded in the S6 commit.
- **Pure-TS math (`geometry.ts`):** `zoomAtPoint(view, factor, userPoint): View` — keeps the document point under the cursor fixed: `pan' = userPoint − (userPoint − pan) · (zoom/zoom')`, then clamps zoom and recomputes pan for the clamp (recorded formula; unit-tested with a fixed-point assertion). *(S12 sweep — S2 correction, commit `87902024`: the pre-implementation formula `· (zoom'/zoom)` did NOT pin the point — it moved it by zoom'²/zoom; the stated intent (fixed point under the cursor) requires `· (zoom/zoom')`, which is what shipped and what the fixed-point unit assertions pin. The clamp is computed first (zoom' = clamp(zoom·factor)) and the same formula re-pins for the clamped zoom'.)*
- **Interaction (recorded decisions):** wheel over the canvas = **zoom to cursor** (plain wheel, no modifier — the canvas fits its container and nothing else scrolls, so wheel-as-zoom has no competing meaning in v1; recorded). **Space+drag = pan** (a modifier layer in `SvgCanvas` that intercepts pointer events *before* tool dispatch; cursor `grab`/`grabbing`; works with any active tool). Keyboard: `+`/`=` zoom in, `-` zoom out (both about the canvas center), `0` reset to `{zoom: 1, panX: 0, panY: 0}` — added to the §2 #13 shortcut set.
- **UI components:** canvas-corner zoom cluster (absolutely positioned over the canvas area): `Button` (ghost, icon-only) zoom-out / zoom-in, a readout showing `Math.round(zoom·100)%` that is itself a `Button` resetting to 100 %, `Tooltip`/`SimpleTooltip` on each. Toolbar untouched (keeps tool semantics clean).
- **UI strings:** hard-coded English ("Zoom in", "Zoom out", "Reset zoom") — §10 entry 17.
- **Tests (core, node):** `zoomAtPoint` fixed-point math + clamp at both bounds + clamp-interaction; `setView` is not undoable (undo after zoom restores nothing). **Tests (apps/web, jsdom):** viewBox string per view state; synthetic zoomed-CTM hit-test injection (§ above); space-drag intercepts before the tool receives the event.
- **Proof:** battery green + dev-run manual check recorded in the S6/S7 commit (zoom→select a handle at 200 %→correct shape transforms).
- **A11y:** zoom buttons have accessible names + tooltips (hard-coded English); `+`/`-`/`0` work when the canvas has focus (§5.4 surface); the readout carries an `aria-label` with the current percentage; no aria-live (zoom is continuous, announcing it would be noise — recorded).

#### 2.1.2 Snapping / alignment guides + grid (#15/#16 → IN)

- **State shape:** `EditorState.view` extends with `showGrid: boolean; snapEnabled: boolean; gridSize: number` — view-level, not undoable, not persisted (same rule as §2.1.1; `gridSize` is a constant **10** px in v1 with the field present so a settings UI is additive later — recorded). Mutated via `commands.setView`.
- **Pure-TS math — new core module `features/svg-editor/src/snapping.ts`:**
  - `type Guide = { axis: "x" | "y"; pos: number; targetId: string | "canvas" }`.
  - `snapDelta(candidate: WorldBox, targets: readonly { id: string; box: WorldBox }[], canvas: { width: number; height: number }, toleranceUser: number): { dx: number; dy: number; guides: readonly Guide[] }` — for each axis, compares the candidate's three anchors (**start / center / end** of the world AABB) against every target's three anchors **plus the canvas edges and canvas center lines**; picks the smallest-offset anchor pair within tolerance; returns the delta and the guide lines to draw. Independent per axis (edge-snap on x does not suppress center-snap on y — recorded).
  - **Tolerance is screen-constant:** `SNAP_TOLERANCE_PX = 6` screen px → `toleranceUser = 6 / view.zoom` (computed by the caller; pure function takes user units). This is why snapping needs zoom in the loop handled *outside* the math — recorded.
  - **Multi-select interaction:** the select tool snaps the **aggregate selection box** (`geometry.selectionWorldBox`, §2.1.3) — individual members ride the same delta.
- **Interaction plumbing (S3 select tool + S6 canvas):** during a move gesture, each pointermove computes the raw delta, applies `snapDelta` when `snapEnabled`, dispatches the **snapped** transform (§2.1.3 transient command), and hands the resulting guides to the renderer as **transient overlay input** — guides are gesture chrome, NOT model state and NOT `EditorState` (the overlay `syncOverlay(state, overlay)` signature grows an `overlay.snapGuides` parameter; recorded so the "DOM never owns state" rule stays intact — the state lives in the tool's gesture scope, exactly like the in-flight draft shape, §3.5).
- **Guide + grid rendering (S6 renderer, within the ban-list):** guides = `<line>`s in the existing overlay `<g data-editor-overlay>` (attribute-only `attr()` writes). Grid = one `<defs><pattern id="svg-editor-grid" width=10 height=10 patternUnits="userSpaceOnUse">` with a single path line + **one `<rect>` filled with `url(#svg-editor-grid)`** covering the canvas — O(1) DOM regardless of canvas size (the pattern tiles in the renderer, not per-cell elements; recorded). The grid `<g data-editor-grid>` sits **below** the shapes group; toggling flips a `display` attribute — no re-creation. Pattern/rect are renderer-owned children (React still owns only the `<svg>` element itself — ownership split preserved).
- **UI components:** two `Toggle`s (or `Button aria-pressed` — match the toolbar's active-tool pattern) in the toolbar's view cluster: grid on/off, snap on/off, each with accessible name + tooltip.
- **UI strings:** "Grid", "Snapping" (hard-coded English).
- **Tests (core, node):** `snapDelta` — edge/center alignment per axis, tolerance boundary (in/out by epsilon), canvas-center candidate wins over nothing, zoom-scaled tolerance computed by caller, multi-select union box snapped as one; guides array shape. **Tests (apps/web, jsdom):** grid pattern rendered once + toggle via attribute; guides appear in overlay during a synthetic snapped drag and clear after.
- **Proof:** battery + dev-run screenshot with visible guides (`step6-svg-editor-snap-*.png`, GUI-stage naming per `/home/tyfon/ERP_ARTIFACTS/INSTRUCTIONS.md`).
- **Performance (risk, §8.14):** `snapDelta` is O(n) over all shapes per pointermove — fine at the documented hundreds-of-nodes scale; the seam if large docs ever jank is a spatial index (interval tree over worldBoxes) behind the same pure signature. Grid is O(1) by construction.

#### 2.1.3 Multi-select (#17 → IN)

- **State shape:** none — `selection: readonly string[]` was designed for this from day one; the model and store need zero changes.
- **Gestures (S3 select tool):**
  - **Shift + pointerdown on a shape** toggles its id in the selection (add if absent, remove if present); the gesture then drags the whole selection.
  - **Pointerdown on empty canvas** starts a **marquee**: the renderer draws a rubber-band rect (overlay `<g>`, transient — same mechanism as snap guides); shapes whose **world AABB intersects** the marquee at pointerup become the selection. A pointerup within **3 px** of pointerdown (threshold recorded) is a plain click → deselect (the pre-P2 behavior is preserved for the no-drag case).
  - Marquee **replaces** the selection; shift-click **extends/toggles** it (mainstream split — recorded).
- **Pure-TS math (`geometry.ts`):** `shapesInRect(shapes, rect: WorldBox): readonly string[]` (AABB intersection over worldBoxes); `selectionWorldBox(shapes): WorldBox | null` (union of member worldBoxes, for anchored transforms + snapping + readouts).
- **Commands:** new bus variant `{ type: "transform-shapes"; changes: readonly { id: string; matrix: Matrix6 }[] }` — one dispatch moves/scales/rotates the whole selection atomically; single-shape gestures use it with one entry, so **undo semantics are uniform**. Scale/rotate anchor on `selectionWorldBox` (center-anchored rotate, corner-anchored scale of the union box — per-shape matrices compose around it in the tool; recorded).
- **Undo semantics — one command per gesture (the §3.6 seam promoted from "recorded refinement" to IN):** the bus grows `dispatch(cmd, { transient: true })` — during an active gesture (marquee/drag/scale/rotate), transient commands **replace the pending entry** instead of stacking (the bus tracks a gesture by a `gestureId` the tool opens/closes); pointerup finalizes. Result: one undo entry per gesture for every transform, single-shape included — strictly better than the pre-P2 per-move stacking, and it is what multi-select requires to be usable (a 50-shape marquee drag must not produce 50 undo steps).
- **Layers panel interplay (§2.1.5):** clicking a row calls the same `select([id])`; shift-clicking a row toggles — canvas and panel stay in lockstep through the one `selection` slice (no second selection state anywhere — the `svg.select.js` rejection rationale, §2 #29, holds).
- **UI components:** marquee + guides are renderer overlay chrome (no React components); selection readout in the properties panel shows the hard-coded-English "{count} shapes selected" string when > 1.
- **UI strings:** "{count} shapes selected" (hard-coded English; count interpolated).
- **Tests (core, node):** `shapesInRect` intersection math; `transform-shapes` reducer (all-or-nothing, one snapshot); transient coalescing (N transient dispatches + finalize = exactly one undo entry; undo restores pre-gesture doc); shift-toggle semantics via synthetic `ToolPointerEvent`s against a real store; marquee replace vs shift-click extend.
- **Proof:** battery + synthetic-event test matrix recorded in the S3 commit; dev-run check in S6.

#### 2.1.4 Autosave / localStorage persistence (#21 → IN)

- **What is stored — adjudicated:** the **model JSON** (`JSON.stringify(document)` — the model is already plain data), NOT SVG text: lossless (session ids, `Matrix6` arrays, path `d` strings survive exactly), no re-parse on restore, and the parser's skip-list can never silently eat a draft. The v1-P note ("the whole document serializes with `serializeDocument` — persistence is a later stage") stands for **download**; persistence is a separate, simpler path.
- **Schema-version envelope — the schema-evolution burden, designed now:**
  - Storage key: `bluevoid.svg-editor:draft:v1` (single key; the schema version lives **inside** the envelope so migrations are code, not re-keying — recorded).
  - Envelope: `{ schema: number; doc: EditorDocument; savedAt: number }`, `DRAFT_SCHEMA = 1` at P2.
  - **Pure core module `features/svg-editor/src/persistence.ts`:** `encodeDraft(doc): string`, `decodeDraft(raw: string | null): { doc: EditorDocument } | null`. Migration story: `MIGRATIONS: Record<number, (doc: any) => EditorDocument>` — a chain keyed by the schema a stored envelope was written at; `decodeDraft` applies each migration until `schema === DRAFT_SCHEMA`. **Unknown or newer schema → discard (null)**: a draft from a future app version must never crash or corrupt the current one (recorded rule). Corrupt JSON → discard silently.
- **When to persist (apps/web `draft-persistence.ts`):** subscribe to the store; after any **document-mutating** commit (selection/tool/view changes excluded), debounce **500 ms** (recorded) → `localStorage.setItem` inside try/catch (quota/serialization failure → one sonner toast, no crash loop — recorded). The writer lives in apps/web because localStorage is a browser API — the core package keeps its zero-DOM purity; only the pure encode/decode/migrate live in the core.
- **Restore flow + hydration safety:** on mount, in a **client-only effect** (the pinned server snapshot stays the deterministic default document — §1.2/§3.4 rules), `decodeDraft(localStorage.getItem(key))` → if a doc comes back, `commands.reset(doc)` + a "Draft restored" toast. SSR markup therefore never depends on localStorage.
- **Dirty-state question — adjudicated (the plan deferred it alongside autosave):** **no `beforeunload` dirty-warning in v1.** With debounced autosave the draft always equals the last committed document, so unload loses nothing but at most ~500 ms of uncommitted gesture state (a gesture in flight — nothing an unload handler could save anyway). The warning would be a lie ("you have unsaved changes" when the app just saved them) and browser-annoying. Recorded as this stage's adjudication; revisit only if persistence ever becomes manual.
- **Clear semantics:** `actions.new` / `commands.reset(undefined)` **clears the draft key** (a new document is a deliberate act; restoring the old draft onto it would be wrong). **Open file** replaces the draft with the imported document (the draft means "last edited state", not per-file — one draft slot in v1, recorded). **Download does not clear** (the user may keep editing the same document).
- **UI components:** none beyond the restore toast (sonner, already mounted in the `/erp` layout).
- **UI strings:** "Draft restored", "Could not save the draft" (hard-coded English).
- **Tests:** core (node): encode/decode round-trip, migration chain applied in order (fixture envelopes at schema 0 → 1), unknown/newer schema → null, corrupt JSON → null. apps/web (jsdom + fake timers): debounce (commits within 500 ms → one write), writer skips non-document commits, quota error → toast not crash, restore effect calls `reset` + toast, `actions.new` clears the key, **server render untouched** (getServerSnapshot determinism — hydration probe re-run in S10).
- **Proof:** battery + manual check recorded in the S10 commit (edit → reload → restored; new → draft cleared).

#### 2.1.5 Layers panel + z-order commands (#22/#23 → IN)

- **State shape:** none — z-order **is** document order (`shapes` array, first = bottom); the panel is pure derived UI over `shapes` + `selection`.
- **Commands:** one new bus variant `{ type: "reorder-shapes"; action: "to-front" | "to-back" | "forward" | "backward"; ids: readonly string[] }` — a pure array-reordering reducer; **undoable like everything else**; boundary no-ops (e.g. "to-front" on the top shape) return the same document reference and the bus **skips the stack push** (no empty undo entries — recorded). Multi-select applies to all selected ids preserving their relative order (recorded).
- **UI components — `LayersPanel.tsx` (S9):** stacked **above** the properties panel in the right column (layout §5.2 updated); rows rendered in **reverse document order = top-first display** (matches visual stacking — the panel's first row is the topmost shape). Each row: kind icon (tabler; exact names verified against the installed version at implementation time — the §5.1 verification note applies), hard-coded English kind name ("Rectangle", "Ellipse", "Line", "Path", "Polyline", "Polygon"), and — on hover **and** keyboard focus (a11y) — four icon `Button`s: to-front / forward / backward / to-back, each with accessible name + tooltip. Row click → `select([id])`; shift-click row → toggle in selection (§2.1.3); the selected row highlights via `aria-selected`-style styling and `scrollIntoView` when the selection changes from the canvas (two-way sync through the one `selection` slice). Empty document → "No shapes yet" hint row.
- **Boundary (recorded):** **no drag-to-reorder in v1** — the four commands cover every position and keep undo semantics trivial; drag-reorder is additive UI over the same command later.
- **UI strings (all hard-coded English):** "Layers", "No shapes yet", "Bring to front", "Send to back", "Bring forward", "Send backward", and the six kind names quoted above.
- **Tests:** core (node): reorder reducer for all four actions (single + multi id), boundary no-ops skip the stack, undo restores order. apps/web (jsdom): reverse-order rendering, click-select both directions, shift-toggle, buttons dispatch the right command, keyboard focus reaches row buttons.
- **Proof:** battery + dev-run screenshot (`step6-svg-editor-layers-*.png`) in the S9 commit.

#### 2.1.6 Fill/stroke opacity (#24 → IN)

- **State shape:** `Style` grows `fillOpacity: number; strokeOpacity: number` (0–1, default **1**). **Adjudicated representation: separate numeric fields, NOT baked into rgba strings** — `Style.fill`/`stroke` stay hex-or-null, alpha lives in its own field. Rationale (recorded): serialization stays plain-SVG (`fill-opacity` attributes, the SVG-native split), the ColorPicker's tinycolor2 HSVA state maps cleanly (alpha channel ↔ `fillOpacity`), and "none" color stays orthogonal to opacity.
- **Serialization/parser:** `serializeDocument` emits `fill-opacity`/`stroke-opacity` **omitted when 1** (same omit-the-default discipline as identity transforms, §4.1); the parser imports both from presentation attributes **and** inline `style` declarations (the §4.2 property list grows from three to five). Round-trip test-pinned.
- **Commands:** **none new** — `set-style { ids, patch }` already patches `Style`; opacity is undoable through the existing path (this is the payoff of the command-bus design).
- **UI components:** the ColorPicker kit's **existing `AlphaSlider.tsx`** (it ships in the kit; v1-P kept it out only because opacity was deferred) joins the fill and stroke popovers, bound to `fillOpacity`/`strokeOpacity`; plus numeric `Input`s (0–100 %, integer, step 5 — recorded) in the properties panel under each color row. tinycolor2 HSVA↔alpha conversion follows the kit's existing `useColor` pattern.
- **UI strings:** "Fill opacity", "Stroke opacity" (hard-coded English); the percent input carries an `aria-label` with the current value.
- **Tests:** core: `set-style` patch with opacity fields (reducer + undo); serializer emits/omits the attributes (string snapshots); parser imports both sources; round-trip. apps/web: AlphaSlider moves `fillOpacity` through the store; numeric input commits like §2.1.7.
- **Proof:** battery + download-verified check (opacity attributes present in the exported file) in the S8 commit.

#### 2.1.7 Numeric geometry fields (#25 → IN)

- **State/commands:** **none new** — the fields bind through the existing `update-shape-geometry` command; the panel reads geometry from the snapshot through the bridge.
- **UI components (properties panel, selection of exactly 1):** per-kind `Input type=number` rows — **rect:** X, Y, W, H; **ellipse:** X, Y (cx, cy), W, H (displayed as diameters, mapped to rx/ry at the panel boundary — recorded); **line:** X1, Y1, X2, Y2; **path/polyline/polygon:** bbox **readout only** (no meaningful per-kind inputs — recorded). `Label` + `htmlFor` per §5.4.
- **Commit semantics — adjudicated and recorded:** commit on **Enter or blur**, never per keystroke (per-keystroke would spam the undo stack with half-typed geometry and fight the user mid-typing); **Escape reverts** the field to the committed value; invalid input (NaN, empty, out of range) **reverts silently** to the current value on blur.
- **Validation/clamping — recorded:** coordinates clamp to **±100 000** (generous; the canvas-size 16–8192 precedent is about the canvas, not shape coordinates), sizes clamp to **≥ 0** (negative width/height is legal SVG but meaningless as user intent here).
- **Multi-select:** fields hidden when selection > 1 (the readout shows the selection-count string instead — recorded; multi-geometry editing is not a v1 row).
- **UI strings:** "Position", "Size" group labels; X / Y / W / H / X1 / Y1 / X2 / Y2 field labels (hard-coded English).
- **Tests (apps/web, jsdom):** Enter commits, blur commits, Escape reverts, invalid reverts, clamps applied (boundary values), per-kind field mapping (ellipse diameter↔rx/ry), dispatch goes through `update-shape-geometry` (one undo entry per commit).
- **Proof:** battery + dev-run check in the S8 commit (type a width → shape resizes → undo restores).

#### 2.1.8 Path / polyline / polygon — full import fidelity + the editing boundary (#28 → IN, bounded)

> **THE V1 BOUNDARY — read this before implementing #28. Neither expand nor shrink it silently.**
>
> **IN (v1):** (a) full **import** of `path`, `polygon`, `polyline` alongside the existing kinds, plus **every standard transform syntax** (`translate`, `scale`, `rotate(a[,cx,cy])`, `skewX`, `skewY`, `matrix`, and **transform lists** composed left-to-right) and **`<g>` flattening** (group transforms composed into descendant primitives, nested groups included); (b) **lossless round-trip** — `d` is stored and re-emitted **verbatim**, `points` as number pairs; (c) path/polyline/polygon shapes participate **as first-class shapes**: select, marquee, move, scale, rotate, delete, style + opacity, numeric bbox readout, layers/z-order, snapping (from flattened geometry), undo — everything the existing kinds do.
>
> **DEFERRED with a named seam (adjudicated, operator-visible):** **true node/vertex editing** — dragging individual anchor points or Bézier handles, inserting/deleting vertices, changing segment types (the pen-tool family). Rationale, recorded: vertex editing is a project of its own (handle UX on curved segments, subpath management, `d` reconstruction, its undo story); the operator's row reads honestly as "paths as first-class imported shapes with full fidelity", and the seam is already built: the core's `path.ts` parses `d` → a command list (the hard half), so a later vertex editor = handle overlay over parsed commands + `d` re-serialization. Until that stage, **the raw `d` string is the source of truth** for path geometry; the parsed commands are a derived, cached view — never edit the cache.
>
> **Also NOT in v1 (recorded):** a path **drawing tool** (no pen/pencil tool was requested — paths enter via import only), `text`/`image`/`use`/`defs`-referenced content/clip-path/mask imports (still skipped with the counted toast — text and image are REJECTED rows #18/#19; `use`/clipping are separate projects).

- **Model additions (`model.ts`):**
  ```ts
  interface PathShape     extends ShapeBase { kind: "path";     d: string; fillRule: "nonzero" | "evenodd" }
  interface PolylineShape extends ShapeBase { kind: "polyline"; points: readonly (readonly [number, number])[] }
  interface PolygonShape  extends ShapeBase { kind: "polygon";  points: readonly (readonly [number, number])[] }
  ```
  Discriminated union grows additively (§3.3's promise). `fillRule` imported from the `fill-rule` presentation attribute, default `"nonzero"`.
- **Pure-TS math — new core module `features/svg-editor/src/path.ts`:**
  - `parsePath(d: string): PathCommand[]` — tokenizer for `M m L l H h V v C c S s Q q T t A a Z z` with absolute/relative args and arc flags; malformed `d` → typed `ParseError` (the file is rejected/skipped per §4.2 rules, counted).
  - `flattenPath(cmds, epsPx = 0.25): readonly Point[]` — Bézier flattening (cubic/quadratic via adaptive subdivision to the epsilon; arcs converted to Béziers first) → polyline point list. Pure numbers, node-testable.
  - `pathWorldBox(shape): WorldBox` — AABB of the flattened points × transform. *(S12 sweep — S2 correction, commit `87902024`: this bullet sits under `path.ts`, but `pathWorldBox` needs the matrix layer — it ships in `geometry.ts`; `path.ts` keeps `pathLocalBox` as the path bbox helper. No cycle: geometry.ts imports path.ts at runtime, path.ts imports geometry.ts type-only.)* `shapeLocalBox` (§3.3) grows per-kind cases for all three new kinds (polyline/polygon: min/max of points; polygon implicitly closes for hit/bbox purposes) — **every downstream consumer (hit-testing, handles, marquee, snapping, layers icons) then works unchanged**, which is the whole point of the `shapeLocalBox` seam.
  - `pointInPath(pt, cmds, rule): boolean` — nonzero = winding number, evenodd = crossing parity, after flattening (recorded; the line-style distance-to-segment grab for **polyline** stroke-only shapes reuses the existing line logic).
- **Parser (`parse.ts`) fidelity work:** the five new/extended syntaxes above; `points` attribute parsed tolerant of whitespace/comma separation; **`d` kept verbatim** (no normalization — fidelity is the requirement, and normalizing would make round-trip diffs lie); `<g>` recursion flattens with transform composition; still-skipped set shrinks to `text`, `image`, `use`, `defs` content, clip/mask references, `foreignObject` (counted toast unchanged, #28 row text updated).
- **Serializer (`serialize.ts`):** `<path d="…" fill-rule="…">` with `d` verbatim; `<polyline points="x,y x,y …"/>` / `<polygon …>` with numbers rounded to 3 decimals like all other numerics (recorded: the **only** normalization in the pipeline, consistent with §4.1); opacity attributes per §2.1.6.
- **Renderer:** svg.js factories `path()`, `polygon()`, `polyline()` (§1.3 d.ts cites) — `attr("d")` and `plot(points)` are attribute-level writes inside the ban-list; keyed reconciliation unchanged.
- **UI components:** none new beyond what §2.1.3/§2.1.5/§2.1.7 already specify (layers kind names, bbox readout, skip toast text — all hard-coded English).
- **Tests (core, node):** tokenizer matrix (every command letter, absolute + relative, arc flags, malformed → ParseError); flattening against known shapes (a Bézier-approximated circle's bbox within epsilon of the analytic one); `pointInPath` both fill rules (inside/outside/boundary); transform **list** composition (two-syntax `transform="translate(…) rotate(…)"` → composed Matrix6, verified numerically); `<g>` flattening incl. nesting; **round-trip pinning: `d` string identity** through parse→serialize; `points` round-trip; new-kind reducers (add/update/delete/undo).
- **Proof:** a **fixture SVG exercising every imported feature** (all kinds × all transform syntaxes × a nested group × both fill rules) round-tripped and diffed in the S4 commit; battery; skip-toast count on a text/image-containing fixture.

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
    │  external-store.ts ✓(S0)  model.ts (S1)     geometry.ts (S2)          │
    │  commands.ts + undo (S1)  path.ts (S2)      snapping.ts (S2)          │
    │  tools/registry.ts + select·rect·circle·line tools (S3)               │
    │  serialize.ts (S4)  parse.ts (S4)  persistence.ts — draft envelope (S10)│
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
  fillOpacity: number;        // 0–1, default 1 — P2 (#24, §2.1.6); separate field, NOT baked into rgba
  strokeOpacity: number;      // 0–1, default 1
}

interface ShapeBase {
  id: string;                 // session-local ("s1", "s2", … — per editor instance, §4.2)
  style: Style;
  transform: Matrix6;         // base geometry × transform = world placement
}
interface RectShape    extends ShapeBase { kind: "rect";    x: number; y: number; width: number; height: number }
interface EllipseShape extends ShapeBase { kind: "ellipse"; cx: number; cy: number; rx: number; ry: number }
interface LineShape    extends ShapeBase { kind: "line";    x1: number; y1: number; x2: number; y2: number }
interface PathShape     extends ShapeBase { kind: "path";     d: string; fillRule: "nonzero" | "evenodd" } // P2 §2.1.8 — d VERBATIM (source of truth; parsed commands are a derived cache)
interface PolylineShape extends ShapeBase { kind: "polyline"; points: readonly (readonly [number, number])[] }
interface PolygonShape  extends ShapeBase { kind: "polygon";  points: readonly (readonly [number, number])[] }
type Shape = RectShape | EllipseShape | LineShape | PathShape | PolylineShape | PolygonShape; // discriminated union — new kinds are ADDITIVE

interface EditorDocument {
  canvas: { width: number; height: number };  // the "canvas size setting" (px; viewBox "0 0 w h" at zoom 1)
  shapes: readonly Shape[];                   // document order = z-order (first = bottom)
}

interface EditorViewState {            // P2 — view-level, NOT undoable, NOT persisted (§2.1.1/§2.1.2)
  zoom: number;                        // [0.1, 8]
  panX: number;
  panY: number;
  showGrid: boolean;
  snapEnabled: boolean;
  gridSize: number;                    // constant 10 in v1 (field exists so a settings UI is additive later)
}

interface EditorState {
  document: EditorDocument;
  selection: readonly string[];   // multi-select since P2 (#17, §2.1.3): shift-click + marquee
  activeToolId: string;           // "select" | "rect" | "ellipse" | "line" | registered later
  view: EditorViewState;
  canUndo: boolean;
  canRedo: boolean;               // stacks live OUTSIDE the snapshot (bus-internal) so the
                                  // snapshot stays plain serializable data (§3.6)
}
```

**Transform representation (recorded decision):** base geometry attributes + one affine `Matrix6` per shape — the SVG-native split (`<rect x y width height transform="matrix(…)">`). Chosen over baked geometry because rotation must survive further edits (a rotated rect is not an axis-aligned box), because serialization is then plain SVG (#2/#27-adjacent fidelity), and because hit-testing reduces to one matrix inverse in pure math. **All composition math lives in `geometry.ts`** — `mul`, `applyToPoint`, `invert`, `translate/scale/rotate` composition, `shapeLocalBox` (per kind — **P2: incl. path/polyline/polygon via `path.ts` flattening, §2.1.8**), `worldBox` (local box × matrix, AABB), `pointInShape` (inverse-matrix point → kind containment; line = distance-to-segment ≤ max(strokeWidth, 4 px grab); **P2: path via `pointInPath` winding/parity, polyline = the line rule**), `topmostAt`, `handlePositions` (8 resize + 1 rotate handle, world space), `handleHit` (8 px radius); **P2 additions (§2.1): `selectionWorldBox` (union box of the selection — anchored multi-transforms + snapping), `shapesInRect` (marquee intersection), `zoomAtPoint` (cursor-anchored zoom math)**. svg.js's own `Matrix` class is NOT used in the core (zero-dep bar) — the renderer converts `Matrix6` → svg.js `.matrix()` at the boundary. Every function is number-in/number-out: node-env unit tests, no DOM, no layout (§1.3 consequence 2).

### 3.4 The store contract + the bridge (the ONLY React seam)

`external-store.ts` (seeded, tested — §1.2) defines the contract: **cached snapshot per version · immutable commits · pinned server snapshot · synchronous notify**. On top of it, S1 adds the editor facade:

```ts
// commands.ts (S1) — the single mutation entry point
interface EditorCommands {
  dispatch(cmd: EditorCommand, opts?: { transient?: boolean }): void; // model mutations — undoable (§3.6); transient = gesture coalescing (P2, §2.1.3)
  endGesture(): void;                 // finalizes the pending transient entry (pointerup)
  select(ids: readonly string[]): void; // selection/tool — NOT undoable (recorded)
  setTool(id: string): void;
  setView(patch: Partial<EditorViewState>): void; // P2 — view-level, NOT undoable (§2.1.1)
  undo(): void;
  redo(): void;
  reset(doc?: EditorDocument): void;    // "new canvas" / imported file load / draft restore (P2 §2.1.4)
}
createEditorStore(initial?: EditorDocument) → { store: ExternalStore<EditorState>, commands: EditorCommands }
```

The bridge hook — **port verbatim from the proven spike** (its source is the deleted route; this is the recorded copy):

```tsx
// apps/web/src/page-components/erp/svg-editor/useSvgEditorStore.ts (S5)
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
// tools/registry.ts (S3)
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
- Tools are plain-TS objects/closures holding their own gesture state (drag origin, in-flight draft shape id, original matrix, marquee rect, snap guides) — **testable offline** with synthetic `ToolPointerEvent`s against a real store (S3 tests assert dispatched commands and resulting state, no DOM).
- **v1 tool behaviors (recorded; P2 deltas marked):** `select` — pointerdown hit-tests handles of the current selection first, then `topmostAt` shapes; **shift+pointerdown toggles the shape in the selection and drags the whole selection (P2, §2.1.3)**; drag-on-shape composes translate into the shape(s)' matrix — **snapped when `snapEnabled` (§2.1.2), dispatched as a transient `transform-shapes` command (one undo entry per gesture, §2.1.3)**; drag-on-handle composes scale (anchor = opposite corner/edge of the **selection union box** for multi-select) or rotate (angle from box center to pointer, Shift snaps 15°); pointerdown on empty canvas **starts a marquee (§2.1.3); a click within 3 px of the pointerdown deselects (the pre-P2 behavior)**. `rect`/`ellipse`/`line` — pointerdown seeds a draft shape at the origin, pointermove resizes it (live geometry updates; Shift constrains square/circle/axis-locked line), pointerup commits (`add-shape`) and **stays on the tool** for repeated drawing (recorded; auto-switch-to-select rejected as surprising). Draft in-flight state lives in the tool; committed shapes go through commands → undoable uniformly. **No path-drawing tool in v1 — paths enter via import only (§2.1.8 boundary).**
- Selection overlay (handles, **plus P2: snap guides + marquee rubber-band**) is **renderer-owned chrome**, not model state: `geometry.handlePositions(shape)` is the single source for both drawing (renderer) and hit-testing (tools) — one pure function, no divergence; transient gesture chrome (guides, marquee) reaches the renderer as `syncOverlay` input from the tool's gesture scope (§2.1.2), never through `EditorState`.

### 3.6 Commands + undo/redo (`commands.ts` — S1)

```ts
type EditorCommand =
  | { type: "add-shape"; shape: Shape }
  | { type: "update-shape-geometry"; id: string; geometry: ShapeGeometryPatch } // S12 sweep — S1 correction (commit `e8713390`): the pre-implementation sketch `Partial<RectShape | EllipseShape | …>` is a FACTUAL ERROR — Partial of a union collapses to the members' COMMON keys (id/style/kind/transform) and admits no useful field; the shipped type is `ShapeGeometryPatch` (model.ts), an intersection-of-picks over the per-kind geometry fields
  | { type: "transform-shapes"; changes: readonly { id: string; matrix: Matrix6 }[] } // P2: replaces the pre-P2 single-shape "transform-shape" — one dispatch = one undo entry, any selection size (§2.1.3)
  | { type: "set-style"; ids: readonly string[]; patch: Partial<Style> }              // P2: patch may carry fillOpacity/strokeOpacity (§2.1.6)
  | { type: "delete-shapes"; ids: readonly string[] }
  | { type: "reorder-shapes"; action: "to-front" | "to-back" | "forward" | "backward"; ids: readonly string[] } // P2 (§2.1.5) — boundary no-ops return the same doc and skip the stack push
  | { type: "set-canvas-size"; width: number; height: number };
```

- **Pure reducers** (`applyCommand(doc, cmd) → doc`) — the undoable unit; unit-tested without any store.
- **Undo = document snapshots:** the bus pushes the previous `EditorDocument` (immutable updates + structural sharing keep snapshots cheap) onto an undo stack (cap 100, recorded) per dispatched command; `undo()` pops → restores the document → prunes selection to surviving ids → updates `canUndo/canRedo`. Redo mirrors. Stacks live in the bus, **outside** the snapshot (the snapshot stays plain data; flags ride in `EditorState` so UI reacts through the bridge).
- **Not undoable (recorded):** selection changes, tool switches, **view changes (`setView` — zoom/pan/grid/snap)** — view-level, not document-level; matching every mainstream editor's behavior and keeping the stack honest.
- **Gesture traffic — one undo entry per gesture (P2, promoted from the pre-P2 "recorded refinement"):** during a gesture (move/scale/rotate/marquee drag) the tool dispatches with `{ transient: true }`; transient commands **replace the pending entry** instead of stacking (the bus tracks the gesture via the id passed to `endGesture()`/opened at pointerdown); pointerup finalizes. Result: every gesture — single shape or 50-shape marquee — costs exactly one undo entry. The pre-P2 per-move stacking is superseded; the rAF-coalescing seam (§3.7) remains available on top if profiling ever wants it.

### 3.7 Render driver + canvas component (S6, apps/web)

```ts
// renderer.ts — the SVG.js driver (the ONLY svg.js consumer)
createRenderer(svgEl: SVGSVGElement) → {
  sync(state: EditorState): void;   // idempotent: state → DOM (the purity rule, §1.2 lesson 2)
  syncOverlay(state: EditorState, overlay: { snapGuides?: readonly Guide[]; marquee?: WorldBox }): void;
                                    // selection handles + P2 transient chrome (snap guides, marquee) in <g data-editor-overlay>
  destroy(): void;
}
```

- Keyed reconciliation: `Map<shapeId, svg.js element>`; new → factory per kind (**P2: `path`/`polygon`/`polyline` factories — `attr("d")` / `plot(points)`, attribute-level, inside the ban-list**) + `data-id`; changed → `attr()` (base geometry + style **incl. `fill-opacity`/`stroke-opacity`, omitted at 1**) + `matrix()`/`untransform()` (transform); gone → `remove()`. **Ban-list enforced (§1.3):** no `move`/`center`/bbox-defaults/`screenCTM`/`dmove` — attribute-level writes only, which is what makes the driver jsdom-testable and layout-independent. **P2 additions (all attribute-level):** the grid `<pattern>` def + filled rect (§2.1.2), guides/marquee lines in the overlay group.
- **Ownership split on the `<svg>` element (recorded — subtle but load-bearing):** React renders the `<svg>` node itself with its attributes (`width`/`height` bound to canvas state; **`viewBox` bound to canvas + `view` state per §2.1.1**) via the bridge and **no children**; the renderer owns **children only** (+ the overlay `<g>`). Server HTML, hydration and client renders of the element itself are therefore pure React (deterministic, spike-proven pattern), and svg.js never fights React over the same attributes.
- `SvgCanvas.tsx`: mounts the `<svg>`, creates store+renderer per editor instance, wires pointer events → `getScreenCTM().inverse()` (DOMPoint; tests inject the CTM — **zoom-correct because getScreenCTM includes the viewBox transform, §2.1.1**) → user-space `ToolPointerEvent` → active tool via the registry; **wheel → `zoomAtPoint` (§2.1.1) and space+drag → pan, both intercepted before tool dispatch (recorded)**; sets `style.cursor` from `tool.cursor`; keyboard events route to tool `onKeyDown` FIRST, then the global shortcut bindings (§2 #13). *(S12 sweep — S11 correction, commit `9c61c4df`: the pre-implementation wording "shortcuts → tool `onKeyDown` → global bindings" was a FACTUAL ERROR — a shortcuts-first chain would STEAL Escape (the select tool owns gesture-cancel/deselect and a global binding running first consumes the event before the tool sees it). The shipped chain is tool-first, pinned by the seam tests (mid-move Escape cancels the gesture, selection survives). The core `tools/types.ts` Tool.onKeyDown docstring repeats the old literal order — cosmetic only, recorded in the S11 report.)*
- **Performance seam (recorded):** commits are synchronous per event; React 18+ automatic batching coalesces renders. If drag profiling ever shows jank, the fix is rAF-coalescing inside the command bus (the single mutation entry point) — a contained change, no architecture impact. v1 ships without it (speed priority = simplicity now, measurable later).

## 4. Data / serialization

### 4.1 Output format (`serialize.ts` — S4): plain SVG, no editor metadata

```
<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
  <rect x=".." y=".." width=".." height=".." fill=".." stroke=".." stroke-width=".." fill-opacity=".." stroke-opacity=".." transform="matrix(a b c d e f)"/>
  <ellipse cx=".." cy=".." rx=".." ry=".." .../>
  <line x1=".." y1=".." x2=".." y2=".." .../>
  <path d="..verbatim.." fill-rule=".."/>                                  (P2, §2.1.8 — d emitted verbatim, never normalized)
  <polyline points="x,y x,y .."/>  <polygon points="x,y x,y .."/>         (P2 — numbers rounded to 3 decimals like all other numerics)
</svg>                                                                       (document order = z-order)
```

- Pure string construction (no DOM, no svg.js): numbers rounded to 3 decimals; `null` → `"none"`; identity transform → attribute omitted; **opacity attributes omitted at 1 (P2, §2.1.6)**; `viewBox` mirrors canvas size 1:1 at zoom 1 (user units = px — the simplest honest semantics for a v1 canvas-size setting; recorded; **the saved file is always the un-zoomed document — view state never touches output, §2.1.1**).
- **No internal metadata in the output** — model ids are session-local and re-assigned on import; the file is maximum-compatible plain SVG (opens in any viewer/editor). Download: `serializeDocument` → `Blob(["image/svg+xml"])` → `URL.createObjectURL` → programmatic `<a download>` click → revoke. Filename: source basename + `-edited.svg`, else `drawing.svg` (recorded).
- Not `outerHTML` of the live canvas: svg.js injects `xmlns`/`version`/xlink extras and the overlay group lives in the DOM (§1.3 probe) — the serializer is the single output authority.
- The same function serves future PNG export (#20 — the only DEFERRED row left) and any server-side rendering — it is DOM-free by construction.

### 4.2 Input format (`parse.ts` — S4): full primitive fidelity, honest skips for the rest

`parseSvgDocument(text, { DOMParser })` — the **DOMParser is injected** (browser: `window.DOMParser`; tests: jsdom's — the package stays DOM-free at module scope while testing against a real parser). Rules (recorded; P2 revision per the operator decision, §2.1.8):

- Root `width`/`height`/`viewBox` → canvas size (fallback: 800×600 default; recorded).
- **Imported kinds (P2 — full primitive set):** `rect`, `circle` (→ ellipse, rx=ry), `ellipse`, `line`, **`path` (`d` verbatim + `fill-rule`), `polygon`, `polyline` (`points` tolerant of whitespace/comma separation)**. Geometry from attributes; `fill`/`stroke`/`stroke-width`/**`fill-opacity`/`stroke-opacity`** from presentation attributes and inline `style` declarations (these five properties — recorded, P2 grows the pre-P2 three); **`transform`: every standard syntax — `translate`, `scale`, `rotate(a[,cx,cy])`, `skewX`, `skewY`, `matrix` — and transform LISTS composed left-to-right into one `Matrix6`**; **`<g>` groups are FLATTENED** — the group transform composes into descendant primitives, nested groups included (§2.1.8).
- **Still SKIPPED and counted:** `text`, `image`, `use`, `defs`-referenced content, clip-path/mask references, `foreignObject`, malformed `d`/`points` → toast "N elements skipped (unsupported in v1)" (hard-coded English, §10 entry 17). Rationale recorded: text/image are REJECTED rows (#18/#19); `use`/clipping are separate projects; the skip toast keeps the parser honest about what it did NOT import.
- Ids assigned fresh per import (`s1, s2, …` per editor instance — deterministic, collision-free within a document).
- Malformed/empty/no-supported-shapes input → typed `ParseError` → error toast (hard-coded English), document untouched.
- Round-trip guarantee (test-pinned): serialize(parse(serialize(doc))) ≡ doc for the full imported set — **`d` string identity, `points` numeric equality (§2.1.8)**. *(S12 sweep — S4 clarification, commit `7edc4773`: "≡ doc" is TYPE-LOOSE as pinned — the contract is (a) STRING stability: serialize(parse(serialize(doc))) === serialize(doc), exact, from the first serialization onward (irrational transforms included), and (b) rounding-aware semantic equality for imported documents (the 3-decimal rounding of §4.1 is the only normalization).)*

## 5. GUI direction

### 5.1 Route + navigation

- **Route:** `apps/web/src/routes/erp/svg-editor.tsx` — `createFileRoute("/erp/svg-editor")` + `beforeLoad: requireEmployee()` + redirect (the `calendar.tsx` precedent verbatim). Path proposal per the stage brief; the editor is an authenticated ERP screen like every `/erp/*` page.
- **Navigation entry:** `navigationData.tsx` — `svgEditor: { label: "Edytor SVG" (hardcoded Polish per that file's convention), Icon: IconPaint, href: "/erp/svg-editor", entryName: "svg-editor", gradient: { from: "#0B7285", to: "#66A80F", deg: 105 } }` (non-debug, always visible like chat; gradient picked from the existing family, non-colliding). Icon names verified against `@tabler/icons-react` 3.60: `IconPaint`, `IconMouse`, `IconSquare`, `IconCircle`, `IconLine`, `IconArrowBackUp`/`IconArrowForwardUp` (undo/redo — `IconUndo`/`IconRedo` do NOT exist in 3.60), `IconFilePlus`, `IconFileUpload`, `IconDownload`.

### 5.2 Layout + components (app-local `@/components/ui` only — NOT `@bluevoid/ui`)

```
┌ Toolbar ───────────────────────────────────────────────────────────────┐
│ [select][rect][ellipse][line] │ [undo][redo] │ [grid][snap] │ [new][open][download] │
├ Canvas area (scroll/center) ──────────────────────┬ Layers panel (P2) ─┤
│   <svg> — renderer-owned children, React-owned    │ top-first list of  │
│   attrs; overlay <g> for handles + snap guides    │ shapes; click =    │
│   + marquee; grid <pattern>; corner zoom cluster  │ select; z-order    │
│   [−][100%][+] + reset (P2, §2.1.1)               │ buttons per row    │
│                                                   ├ Properties panel ──┤
│                                                   │ SELECTION (≥1):    │
│                                                   │   fill [picker|hex │
│                                                   │   |alpha|none]     │
│                                                   │   stroke … + opacity│
│                                                   │   width [slider]   │
│                                                   │   x/y/w/h [inputs] │
│                                                   │   (P2, §2.1.7)     │
│                                                   │ CANVAS (always):   │
│                                                   │   w/h [inputs] +   │
│                                                   │   preset [select]  │
└───────────────────────────────────────────────────┴─────────────────────┘
```

- Height `h-[calc(100vh-3.5rem)]` (chat/calendar pattern); desktop-first, the right column (layers + properties) stacks below the canvas under `lg` via plain Tailwind variants (no Sheet/mobile swap needed for a drawing surface — recorded).
- **Toolbar:** `Button` (ghost/outline variants) with `aria-pressed` on the active tool + accessible names; the tool list renders from `registry.list()` (§3.5) — UI never hardcodes tools. Undo/redo disabled from `canUndo/canRedo`. **P2 view cluster:** grid + snap toggles (§2.1.2); zoom lives in the canvas corner cluster, not the toolbar (§2.1.1).
- **Canvas size setting:** `Input` (type number, min/max bounds recorded: 16–8192 px) for width/height + `Select` presets (800×600, 1280×720, 1920×1080, 794×1123 ≈ A4@96dpi — recorded) dispatching `set-canvas-size`.
- **Fill/stroke:** the ColorPicker kit in its `EditableColor.tsx` composition — `Popover` + `ColorArea` + `HueSlider` + `InputColor` (hex) + a "none" toggle button; **the kit's existing `AlphaSlider` is IN since P2** (§2.1.6 — bound to `fillOpacity`/`strokeOpacity`, not baked into the hex); tinycolor2 HSVA→hex conversion at the store boundary (the kit's existing pattern). Stroke width: `Slider` (0–24, step 1) + numeric `Input`. **P2 numeric geometry inputs** per §2.1.7 (commit on Enter/blur, clamped).
- **Layers panel (P2, §2.1.5):** right column, above properties; reverse document order (top-first), click/shift-click select both ways, four z-order buttons per row.
- **Empty state:** no document loaded → canvas with the default size + hint text (hard-coded English, §10 entry 17) — toolbar fully functional (draw without opening anything).
- **Toasts:** sonner (already in the `/erp` layout) for parse errors, skip counts, download failures, draft restore/save-failure (P2, §2.1.4). No confirmation toasts (download is self-evident).
- **All UI strings hard-coded English** (§5.3) — labels, tooltips, aria-names, toasts.
- Component-source rationale: identical to the email plan §4.3 — the app imports no `@bluevoid/ui`; adopting it here would split the repo into two component dialects for one feature. The 6.5 sweep reconciles app-local vs library repo-wide later; the editor sits in `page-components/erp/svg-editor/` where the sweep looks (§8.10).

### 5.3 UI language — hard-coded English (P2 operator decision)

The pre-P2 plan specified a nested `svgEditor` i18n namespace (en + pl keys, parity test, i18n-1/i18n-2 stage halves). **The operator removed i18n from the editor entirely on 2026-12-24** (§10 entry 17, verbatim there): the editor UI ships with **hard-coded English strings only** — no `@bluevoid/i18n` keys, no en/pl parity requirement, no i18n test for the editor surface. Every string literal (labels, tooltips, aria-names, toast texts, the skip-count message with its `{count}` interpolation) is written directly in the component that uses it. Recorded implementation convention (my judgment, undoable): keep user-facing literals grouped as constants at the top of each component file, so a future i18n pass — if the operator ever wants one — is a mechanical extraction. The rest of the repo's i18n setup is untouched; the editor simply does not participate.

### 5.4 A11y + responsive (recorded scope)

Toolbar buttons: accessible name + tooltip + `aria-pressed`; roving not needed (few, always-visible buttons). Canvas: `tabIndex=0` + `aria-label` (hard-coded English) so keyboard users can focus the surface; arrow-nudge makes the selection operable without a mouse; an `aria-live="polite"` region announces selection changes (shape kind + size, hard-coded English template) and tool switches. Properties controls: `Label` + `htmlFor`; the hex input is the accessible fallback path for the color popovers. **P2 additions:** layers-panel rows are focusable with reachable z-order buttons (§2.1.5); zoom cluster buttons named + keyboard-reachable (§2.1.1). Focus traps: none needed (no v1 dialogs). Full screen-reader shape manipulation is out of v1 scope — recorded as a follow-up with the seams named (geometry + commands are already UI-agnostic). Responsive: §5.2 stacking only.

## 6. Test strategy

- **Core (package, node env, fully offline):** store semantics (10 tests — seeded, §1.2); model reducers (add/update/delete/canvas/style, immutability); geometry (matrix mul/inverse/apply, per-kind containment, line-distance grab, handle positions/hit, topmost ordering — numeric assertions); commands + undo/redo (stack semantics, cap, selection pruning on undo, non-undoable actions); tools (synthetic `ToolPointerEvent`s against a REAL store: select-drag composes translate, handle-drag composes scale/rotate, creation gestures commit `add-shape`, Shift constraints); serializer (string snapshots, rounding, none/identity handling, round-trip vs parser); parser (jsdom's DOMParser injected: full primitive fidelity per §4.2, circle→ellipse, transform-list import, `<g>` flattening, skip counting, malformed → ParseError). **P2 additions (each design in §2.1 carries its own test list):** path tokenizer/flattening/point-in-path + both fill rules (§2.1.8); transform-list composition + `<g>` flattening (§2.1.8); snapping math incl. zoom-scaled tolerance + union-box snapping (§2.1.2); `zoomAtPoint` fixed-point + clamps (§2.1.1); `shapesInRect`/`selectionWorldBox` (§2.1.3); `transform-shapes` atomicity + transient coalescing = one undo entry per gesture (§2.1.3); `reorder-shapes` all actions + no-op stack skip (§2.1.5); opacity in `set-style`/serializer/parser round-trip (§2.1.6); draft encode/decode/migration/discard rules (§2.1.4).
- **apps/web (S5 adds the first app-level runner: vitest + jsdom + @testing-library/react — the pattern every feature package already uses; `packages/ui` is the jsdom precedent):** bridge hook tests (`renderHook`: memoization — repeated reads with unchanged snapshot return identical references; server snapshot path; object selectors); renderer tests (jsdom + `registerWindow` + real svg.js 3.2.12: state→attributes per kind, keyed reconciliation add/update/remove, identity→`untransform`, overlay isolation, ban-list conformance by construction); shortcuts (synthetic events → store actions, typing-context guard). **P2 additions:** viewBox-per-view-state + synthetic zoomed-CTM hit-test injection + wheel/space-drag interception (§2.1.1); grid pattern + guides/marquee overlay chrome (§2.1.2/§2.1.3); layers panel rendering/selection-sync/z-order buttons (§2.1.5); AlphaSlider + numeric-field commit/blur/Escape/clamp behavior (§2.1.6/§2.1.7); draft persistence writer/restore/clear with fake timers + untouched server render (§2.1.4). **No i18n tests exist or are required for the editor surface (§5.3).**
- **Gating:** everything above runs offline in the battery (no DB, no network, no IMAP — the program has no server surface at all). GUI stages add dev-server evidence + screenshots per `/home/tyfon/ERP_ARTIFACTS/INSTRUCTIONS.md` (`step6-svg-editor-*-final.png`) and a hydration probe of the route reusing the spike probe pattern (§1.2 scripts).
- **Battery discipline:** unchanged — Node 22 via nvm, `packages/db` dist rebuilt first (landmine), baseline 563 pass + 52 skip grows by the new packages' tests (this stage: +10 → 573 expected).

## 7. Implementation staging

S0 landed in stage P; **S1…S12 (P2 restaging) are sequential**, one per concern (the operator's standing email-plan pattern), each ending battery-green offline + committed + pushed to `new_2026`. The restaging absorbs the §2.1 additions in dependency order: every new stage is pure-core-before-UI, and nothing lands without its own proof. Suggested commit splits inside stages are recorded; the orchestrator may dispatch in order without re-deriving anything. **No stage carries an i18n half** — the editor ships hard-coded English (§5.3, §10 entry 17).

| # | Stage | Scope | Key files | Proof | Depends | Suggested commits |
|---|---|---|---|---|---|---|
| **S0** | **Spike + plan + foundation (DONE — stage P)** | Sync-path proof (dev+prod probes), `features/svg-editor` seed (`external-store.ts` + 10 tests), svg.js 3.2.12 installed, plan doc, TODO 6.8 (unchecked), spike route removed + routeTree restored | `features/svg-editor/*`, `apps/web/package.json`, `pnpm-lock.yaml`, `docs/svg-editor-plan.md`, `TODO.md` | probes PASS (§1.2), package tests 10/10, battery green (§9) | — | spike/proof · plan doc · TODO entry |
| S1 | Core model + commands | `model.ts` — 6 shape kinds (path/polyline/polygon added, `d` verbatim), `Style` opacity fields, `EditorViewState`; `commands.ts` + `createEditorStore` — `transform-shapes`, `reorder-shapes`, transient coalescing (`endGesture`), `setView`, undo/redo stacks; reducers | `features/svg-editor/src/{model,commands}.ts` + tests | unit tests (pure, offline): reducer matrix per kind, undo semantics, transient = one entry per gesture, view/selection non-undoable, reorder no-op skip | S0 | model+kinds · commands+undo+transient |
| S2 | Geometry + path math + snapping | `geometry.ts` extensions (`selectionWorldBox`, `shapesInRect`, `zoomAtPoint`, per-kind `shapeLocalBox` incl. path kinds); **new `path.ts`** (tokenizer, flatten, bbox, `pointInPath` both rules); **new `snapping.ts`** (`snapDelta`, `Guide`, screen-constant tolerance) | `features/svg-editor/src/{geometry,path,snapping}.ts` + tests | numeric tests (pure, offline): tokenizer matrix (all commands, rel/abs, malformed), flattening vs analytic bbox, winding/parity containment, transform-list composition math, snap anchors/tolerance/union-box, zoom fixed-point + clamps | S1 | geometry-ext · path.ts · snapping.ts |
| S3 | Tool system | `tools/registry.ts` + select/rect/circle/line tools; gesture state machines; Shift constraints; **P2: shift-toggle, marquee (3 px click threshold), snap-aware transient drags, union-box-anchored handle transforms** | `features/svg-editor/src/tools/*` + tests | synthetic-event tests against a real store (no DOM): marquee replace vs shift extend, one undo entry per gesture, snap correction applied, registry open/close | S2 | registry+select · create-tools |
| S4 | Serialization + parsing (full fidelity) | `serialize.ts` (path `d` verbatim, `points`, opacity attrs omitted at 1, `fill-rule`); `parse.ts` (injected DOMParser: all primitive kinds, **every transform syntax + lists**, `<g>` flattening, opacity import); round-trip guarantee | `features/svg-editor/src/{serialize,parse}.ts` + fixture | string snapshots; jsdom parser tests; **fixture SVG exercising every imported feature round-trips and diffs**; `d`-identity + `points` round-trip pins | S1,S2 | serialize · parse+fixture |
| S5 | App test runner + bridge hook | vitest+jsdom+@testing-library/react setup for apps/web; `useSvgEditorStore.ts` (§3.4 verbatim) + hook tests | `apps/web/vitest.config.ts`, `apps/web/package.json`, `page-components/erp/svg-editor/useSvgEditorStore.ts` + tests | hook tests: caching discipline, server snapshot, memoized object selectors | S0 | infra · hook+tests |
| S6 | Renderer + canvas | `renderer.ts` (SVG.js driver, ban-list §3.7; **P2: path/poly factories, opacity attrs, grid pattern, guides/marquee overlay**); `SvgCanvas.tsx` (pointer plumbing, zoom-correct CTM injection, **wheel zoom + space-drag pan**, corner zoom cluster §2.1.1) | `page-components/erp/svg-editor/{renderer,SvgCanvas}.tsx` + jsdom tests | renderer DOM tests (attribute-level, offline); synthetic zoomed-CTM hit-test; manual dev-run: draw + select + transform + zoom with a bare harness | S2,S3,S4,S5 | renderer+tests · canvas+zoom |
| S7 | Route + layout + toolbar + canvas setting + nav | `routes/erp/svg-editor.tsx` (requireEmployee), page shell (canvas + right column sized for layers/properties), `Toolbar.tsx` (from `registry.list()` + **grid/snap toggles**), canvas-size controls, navigationData entry | route + `page-components/erp/svg-editor/*`, `navigationData.tsx` | gated route renders; tools switch; canvas resizes; nav entry; hydration probe clean; screenshots `step6-svg-editor-shell-final.png` | S6 | route+shell · nav |
| S8 | Properties panel + opacity + numeric fields | fill/stroke (ColorPicker-kit popover + hex + none + **AlphaSlider §2.1.6**), stroke width slider/number, **numeric geometry inputs §2.1.7 (Enter/blur commit, Escape revert, clamps)**, selection readout incl. multi-count | `page-components/erp/svg-editor/PropertiesPanel.tsx` + tests | select→restyle→canvas reflects; opacity present in download-verified file; numeric commit/clamp behavior tests; screenshots | S7 | panel · numeric+opacity |
| S9 | Layers panel + z-order UI | `LayersPanel.tsx` (§2.1.5): top-first list, click/shift-click two-way selection, four z-order buttons per row (hover + focus reachable), empty hint | `page-components/erp/svg-editor/LayersPanel.tsx` + tests | render-order + selection-sync + button-dispatch tests; dev-run screenshot `step6-svg-editor-layers-final.png` | S7 | panel+tests |
| S10 | Autosave / persistence | core `persistence.ts` (draft envelope, migration chain, discard rules); apps/web `draft-persistence.ts` (debounced writer, client-only restore effect, clear-on-new), toasts (§2.1.4) | `features/svg-editor/src/persistence.ts` + `page-components/erp/svg-editor/draft-persistence.ts` + tests | core migrate/discard tests (node); writer/restore/clear tests (fake timers); hydration probe re-run (server render untouched); manual edit→reload→restored check recorded in commit | S5,S7 | core envelope · wire+restore |
| S11 | File I/O + shortcuts + a11y + responsive | `file-io.ts` (open via input/parse, download via serializer+Blob), `shortcuts.ts` (§2 #13 **incl. zoom keys**), aria-live region, focus/labels pass, mobile stacking | `page-components/erp/svg-editor/{file-io,shortcuts}.ts` + tests | open→edit→download→re-open round trip (recorded in commit); shortcut matrix test; screenshots `step6-svg-editor-final.png` | S4,S8 | file-io · shortcuts+a11y |
| S12 | Closeout | full-program e2e evidence pass, doc touch-ups, **check TODO 6.8**, stage report | report + `TODO.md` | battery green; round-trip evidence; 6.8 checked | all | docs |

**Ordering rationale (P2 restaging):** S1–S4 are pure-core stages (provable without any UI — the speed priority: the risky logic, now including path math and snapping, lands behind tests first); S5 stands up the app-side test infrastructure once, before the first DOM-level stage; S6 isolates the SVG.js integration (the only library-coupled stage) behind jsdom tests + a bare harness; S7–S11 are product surface over proven pieces (route/layout → properties+opacity+numeric → layers → persistence → I/O+polish), mirroring the email plan's API-before-GUI ordering; S12 is the closeout that checks 6.8. Merge allowance: S8+S9 and S2's three commits may merge under budget pressure; **no stage may cross the core→UI boundary in the other direction**.

## 8. Risks and defaults (recorded — nothing blocks an implementer)

| # | Risk / question | Default decision |
|---|---|---|
| 1 | svg.js is single-maintainer OSS (facts §1.3: active, but a bus factor) | Operator's choice binding; the renderer seam (§3.7) makes the library swappable behind one file; version pinned exact (3.2.12) in apps/web; legacy root's 3.2.4 untouched. |
| 2 | svg.js positional sugar bakes base attributes (probed §1.3) | Renderer ban-list (§3.7) + tests; geometry never delegated to svg.js. |
| 3 | bbox/getScreenCTM absent headless (probed) | Pure-TS geometry with injected CTM (§3.3/§3.7); jsdom tests are the standing proof the ban-list holds. |
| 4 | Multi-render around hydration in dev (spike-observed §1.2 lesson 2) | Render-purity rule (§3.4 rule 3); renderer is idempotent `sync(state)`; S7 runs the hydration probe on the real route; S10 re-runs it after wiring localStorage restore (server render must stay untouched). |
| 5 | routeTree churn (spike-observed §1.2) | After any route add/remove: `git diff routeTree.gen.ts` and keep the Start-plugin tail; `tsr generate` alone drops it — restore from git when the route set is unchanged (as S0 did). |
| 6 | packages/db stale-dist landmine | Unchanged battery convention (db build first). The editor touches no DB — zero migration/schema risk by construction. |
| 7 | ColorPicker alpha vs opacity (was #24 deferred; **resolved by P2**) | Opacity is IN (§2.1.6): the kit's existing AlphaSlider binds `fillOpacity`/`strokeOpacity` as separate `Style` fields — alpha is never baked into the hex; tinycolor2 still converts at the boundary. |
| 8 | Import fidelity (**P2: greatly widened**) | Full primitive fidelity since P2 (§2.1.8/§4.2): all geometry kinds + every transform syntax + group flattening. What remains skipped (`text`, `image`, `use`, defs content, clip/mask) still gets the counted, honest skip-toast; the parser seam stays additive. |
| 9 | Gesture performance at pointermove cadence | Transient coalescing (one entry per gesture, §3.6) + React batching; rAF-coalescing seam named in the bus (§3.7); measure in S6 manual run, act only if janky. |
| 10 | 6.5 sweep / 6.6 guide composition | Editor uses app-local primitives + `page-components/erp/svg-editor/` layout (email-plan §4.3 doctrine) → the sweep treats it like every page; the 6.6 guide (written last) describes exactly this doc's surface: route, toolbar, panel, shortcuts, download flow. |
| 11 | "Simple" drifting during implementation | §2's v1 line (P2 revision) is the contract; anything not listed there is DEFERRED/REJECTED and needs a new operator decision, not implementer discretion. The P2 revision itself is the clause working as designed: the operator moved 8 items in, and the plan was amended with designs + a decision-log entry rather than silent expansion. |
| 12 | **localStorage schema evolution (P2)** | Stored drafts outlive the model — the burden the pre-P2 plan flagged. Designed now (§2.1.4): versioned envelope with a `schema` field + a migration chain in pure `persistence.ts`; unknown/newer schema → discard; corrupt JSON → discard silently. Migrations are code reviewed like everything else; the key never re-versiones. |
| 13 | **Path round-trip fidelity (P2)** | `d` is stored and emitted **verbatim** (§2.1.8) — the only normalization anywhere is 3-decimal rounding of `points`/geometry numerics (consistent with §4.1). The fixture-SVG round-trip test (S4) pins it; any future `d` normalization would have to break that test on purpose. |
| 14 | **Snap performance with large docs (P2)** | `snapDelta` is O(n) over shapes per pointermove; grid is O(1) (`<pattern>`, §2.1.2). Fine at the documented hundreds-of-nodes scale; the seam if large docs jank is a spatial index behind the same pure signature — measure in S6, act only if janky. |
| 15 | **Zoom + hit-test correctness (P2)** | The pure-geometry hit-test claim only holds if the injected CTM includes the viewBox transform — it does (`getScreenCTM` maps user→screen through viewBox; §2.1.1). Pinned by a synthetic **zoomed-CTM** injection test in S6 (jsdom has no real layout, so the synthetic matrix is the honest proof) + a manual zoomed-selection check in the S6 bare-harness run. |

## 9. Verification of this planning stage

- **Sync-path proof:** dev probe **16/16 PASS** (`/tmp/opencode/step68-spike-probe.mjs --env=dev` → `step68-spike-dev.json`), production probe **13/13 PASS** (`--env=prod` → `step68-spike-prod.json`); commands in §1.2. Bar held: zero hydration mismatches (dev + prod bundle), zero unexplained console errors — the step6-verify-pages baseline.
- **SVG.js facts:** jsdom battery 20/22 (`/tmp/opencode/svgjs-jsdom/research.mjs`; the 2 fails are the recorded getBBox bans), bundle sizes + maintenance data measured from the installed 3.2.12 and npm/GitHub APIs (§1.3), API surface cited against the installed d.ts.
- **Seeded foundation:** `pnpm --filter @bluevoid/svg-editor test` → 10/10; lint + typecheck clean.
- **Battery (Node 22.24.0 via nvm, pnpm 12.30.1):** `pnpm --filter @bluevoid/db build` → typecheck → lint → test → build, all green at this head; test count 563+52 baseline **plus the 10 new store tests** (final numbers in the stage report).
- **Tree hygiene:** spike route removed; `routeTree.gen.ts` byte-identical to its committed state; the only repo changes are the seeded package, the two dependency lines (`@svgdotjs/svg.js`, `@bluevoid/svg-editor` in apps/web) + lockfile, this doc, and TODO 6.8 (unchecked).
- Committed and pushed to `new_2026` per the workflow rule; commit messages record the decisions (§10) since the operator is asleep.
- **P2 revision (docs-only, operator awake):** the §2.1 designs, §7 restaging and §10 entries 16–17 are verified by the same battery re-run (no code changed); stage report: `/home/tyfon/ERP_ARTIFACTS/step6-svg-plan-p2-report.md`.

## 10. Decision log (for commit messages and future readers)

1. **Sync path PROVEN and adopted** — `useSyncExternalStore` over a plain-TS version-cached store is the only React seam; spike evidence dev+prod (§1.2). The operator's "useExternalStore" naming is recorded once as this API.
2. **Model-first source of truth**; SVG.js is a render driver behind a ban-listed attribute-only seam (§3.2, §3.7) — trade-off table recorded; the spike + jsdom battery support it (§1.2, §1.3).
3. **`@svgdotjs/svg.js` 3.2.12 installed in apps/web** (current v3, operator-binding); maintenance facts recorded; no blocking flaw; no substitution.
4. **Geometry/hit-testing/transform math are pure TS** in the core (`Matrix6`, injected CTM) — headless-testable, layout-independent, driver-swappable (§3.3).
5. **Tool registry is the extensibility seam**: register/get/list; toolbar renders from the registry; new tools touch zero core code (§3.5).
6. **Commands are the only mutation path**; undo/redo = document snapshots (cap 100), document-level ops only; selection/tool changes not undoable (§3.6). IN per adjudication #12.
7. **Shape representation**: base geometry + affine `Matrix6` per shape (SVG-native, rotation-preserving, serializes to `transform="matrix(...)"`) (§3.3).
8. **Output is plain SVG with no editor metadata**; download via the pure serializer (not `outerHTML`); input parses a supported subset with counted skips (§4). *(Input fidelity widened by P2 to the full primitive set — §4.2, entry 16.)*
9. **Ownership split on the `<svg>` node**: React owns the element + its attributes; the renderer owns children + overlay (§3.7) — hydration-safe by the spike's pattern.
10. **Render purity is a hard rule** (spike lesson: dev multi-render around hydration broke a render-phase counter) (§1.2, §3.4).
11. **Stores are per-instance factories**, never module singletons (SSR request hygiene + pinned server snapshot) (§3.4).
12. **Placement**: `features/svg-editor` pure package + apps/web UI glue + `/erp/svg-editor` route (requireEmployee) + nav entry — the chat/email ownership pattern, zero server surface (§5.1).
13. **Adjudications: 13 IN / 12 DEFERRED / 4 REJECTED** over 29 rows; the v1 "simple" line is written down verbatim (§2) and is the contract against drift (§8.11). *(Superseded by entry 16 — counts corrected to 13/11/5 pre-flip, then 23/1/5 after; the v1 line rewritten in §2.)*
14. **Staging S0…S9** (S0 done here; spike kept as the store seed + durable tests, route deleted, routeTree restored) (§7); merge allowances and the no-crossing rule recorded. *(Superseded by entry 16 — restaged S0…S12.)*
15. **TODO 6.8 added unchecked** — it closes only at S9 closeout when the whole program lands. *(Closeout stage renumbered to S12 by entry 16; the box stays unchecked until then.)*
16. **P2 scope revision — operator decision 2026-12-24 (binding, verbatim):**

    > **PULLED INTO v1 (were DEFERRED, now IN — 8 items):**
    > 1. Zoom / pan
    > 2. Snapping / alignment guides + grid
    > 3. Multi-select (shift-click + marquee)
    > 4. Autosave / localStorage persistence
    > 5. Layers panel + z-order commands (bring/send forward/backward)
    > 6. Fill/stroke opacity
    > 7. Numeric geometry fields (x/y/w/h inputs)
    > 8. Path/polyline editing + full import fidelity
    >
    > **STAYS DEFERRED:** Export PNG (the only deferred row the operator did NOT select).
    > **STAYS REJECTED:** text tool, image embedding, rect rx, server storage, svg.select.js plugin.

    This is the new operator decision §8.11 requires for a scope change. Concrete designs for all ten flipped rows (§2 #14–#17, #21–#25, #28) are in §2.1; §3–§6 updated to match; §7 restaged S0…S12 in dependency order, every stage battery-green offline. **Adjudications recorded by this revision (best judgment where the operator did not decide, per the brief):** (a) path/polyline **vertex/node editing is DEFERRED with a named seam** — the honest v1 line is full import fidelity + shape-level editing (§2.1.8 boundary box, prominent by design); (b) autosave stores **model JSON in a versioned envelope**, not SVG text; debounced 500 ms; **no `beforeunload` dirty-warning — adjudicated moot with autosave**; draft = one slot ("last edited state"), cleared on new, replaced on open, kept on download (§2.1.4); (c) zoom is a **pure viewBox implementation** (`svg.panzoom.js` stays unused), range [0.1, 8], plain wheel = zoom-to-cursor, view state not persisted; (d) snap tolerance **screen-constant (6 px ÷ zoom)**; grid size fixed 10 px in v1; (e) marquee **replaces** selection, shift-click **toggles**, 3 px click threshold; one undo entry per gesture via transient coalescing (promoted from the pre-P2 refinement seam); (f) opacity = **separate `Style` fields**, never baked into rgba; AlphaSlider (existing kit part) enters the UI; (g) numeric fields commit on **Enter/blur** (not per keystroke), clamp ±100 000 / ≥ 0, single-selection only; (h) layers: **no drag-reorder in v1** (four commands cover every position); (i) `<g>` groups are **flattened** on import; `use`/clip/mask/text/image stay skipped with the counted toast; **no path-drawing tool** (import only); (j) `d` is stored/emitted **verbatim** — the only normalization in the pipeline is 3-decimal rounding of points/geometry numerics.
17. **P2-era operator decision — i18n REMOVED from the editor entirely (binding, verbatim):**

    > **REMOVE i18n FROM THE SVG EDITOR PLAN ENTIRELY.** The editor UI ships with hard-coded English strings only: no @bluevoid/i18n keys, no en/pl parity, no i18n test, and no i18n-1/i18n-2 stage halves. Concretely: (1) in docs/svg-editor-plan.md remove EVERY i18n requirement for the editor — including anything stage P (the pre-revision plan) already wrote (the §3/§5 architecture+GUI mentions of i18n keys en+pl, any i18n test-strategy rows) and anything you added in this revision; (2) restate §7 staging without the i18n halves (S6's i18n-1 and S8's i18n-2 disappear; fold any other affected work accordingly); (3) drop 'i18n keys en+pl' from the 8 rows' expansion requirements; (4) record this operator decision verbatim in the §10 decision log as a P2-era entry and in every commit body touching it.

    Applied throughout: §1.1's i18n inventory row removed, the pre-P2 §5.3 namespace plan replaced by the hard-coded-English decision (§5.3), all stage-P i18n mentions (§4.2 toast, §5.2 empty state, §5.4 aria templates) and all P2-draft i18n key lists stripped, §7 restaged without i18n halves. Recorded convention (judgment call, undoable): user-facing literals grouped as constants at the top of each component file so a future i18n pass — if ever wanted — is mechanical. The repo-wide i18n package is untouched.