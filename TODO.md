# TODO — BlueVoid ERP Modernization

Big-bang migration: the old Next.js 14 app is **never upgraded** — it stays on `master` as a reference until feature parity is reached. The new pnpm monorepo lives in this repo on `new_2026`.

> **Workflow rule:** always commit and push changes to the `new_2026` branch.

> **To be done later:** deployment / CI / CD are out of scope for all five steps.

## Prep (done)

- [x] Rebrand to BlueVoid ERP: package name, manifest, page titles, alts; logo + favicon stolen from blog-tanstack; PWA icons regenerated as `bluevoid-*.png` (`766da73e`)
- [x] Placeholder logo assets stolen from charger-configurator for later dummy content (`2b27498f`) — staged in `public/assets/`, wired up where needed in steps 2–3

## Target layout

```
erp/
├── apps/
│   └── web/              # main app: shell + auth (TanStack Start)
├── features/             # domain plugin packages, one dir per feature
│   └── <feature>/        # each owns its tables, tRPC router and UI, exported via index.ts
└── packages/
    ├── ui/               # shared UI components (shadcn-based), reused by future sub-apps
    ├── test-pages/       # dev-only package: one test page per component
    ├── db/               # thin Drizzle client + ONE migration journal aggregating feature schemas
    └── config/           # shared tsconfig / tooling config
```

- Features are workspace packages (schema + router + UI via `index.ts`); each feature owns its own tables (prefixes optional/deferred).
- Better Auth is **core** (app-level), not a feature.
- Rendering rule: public/auth pages SSR where helpful; authenticated ERP screens client-rendered (judged per page).

## Step 1 — Scaffold the monorepo

- [x] pnpm workspace monorepo (pure pnpm, no turbo), Node 22 LTS + latest pnpm
- [x] `apps/web` scaffolded via shadcn commands: `npx skills add shadcn/ui` then `npx shadcn@latest init --preset bJfEYdKS --template start` (TanStack Start)
- [x] Create `packages/ui`, `packages/test-pages`, `packages/config`, `packages/db`
- [x] Root scripts for dev / build / test / lint / typecheck that work from the repo root
- [x] End state: empty shell runs in dev, builds clean, old app untouched on `master`

## Step 2 — Port all features

- [x] Better Auth: Discord OAuth + email magic link + role gating (port from `src/server/auth`)
- [x] tRPC v11 stable (latest), wire into apps/web
- [x] Drizzle: carry over schema; feature-owned tables; single migration journal in `packages/db`
- [x] Port all ~37 pages from `src/pages` (barcode, calendar, customer, email, expense, global-properties, order, product, settings, task, user, warehouse + auth)
- [x] Port server logic: ~15 tRPC routers, IMAP email (imapflow/mailparser), uploads (formidable/sharp/clamscan), webhooks
- [x] i18n (en/pl) carry over
- [x] **No WebSocket** — live notifications absent until step 4
- [x] End state: every old feature reachable and functional in the new app — Header chrome (global search + notifications panels) ported; legacy notifications were poll-based (`session.me`), never WS-fed, so the no-WS rule blocked nothing (live chat + WS design + the dropped `settings.randomNumber` subscription remain Step 4 scope). Full audit: `/home/tyfon/ERP_ARTIFACTS/step2-verification-report.md` (§7.1 CLOSED)

## Step 3 — Rebuild the UI

- [x] Build out `packages/ui` from the shadcn base (reference: `charger-configurator` — new-york style, Tailwind 4 CSS variables, lucide icons)
- [x] Do NOT blindly overwrite existing components — most differ from the shadcn base; overwrite only if functionality is preserved
- [x] The only acceptance criterion is **functionality** — the look may change
- [x] `packages/test-pages`: one page per component (charger-configurator `/test` pattern), including newer shadcn components and custom ones (ColorPicker, MultiSelect, DisplayCell, Pagination…); imported dev-only
- [x] Component tests (vitest + jsdom already configured); today zero component tests exist — done: 316 tests / 54 files in `packages/ui` covering every shipped component (part 1: customs + interactive base set; part 2: the remainder + presentational set + cheap deep matrices). Documented exclusions and the quirks-asserted-as-is list: `/home/tyfon/ERP_ARTIFACTS/step3-stage-4-report.md`
- [x] Heavy client deps carried over as needed: react-spreadsheet, tiptap, quagga2, react-webcam, svg.js — audit: the four needed deps were already carried at legacy-identical versions and are runtime-verified (scanner webcam+quagga stream, order/task spreadsheet grids, tiptap editors); svg.js adjudicated not needed (its only legacy consumer chain is dead code — commented out in the legacy order page). No removals, no additions. Report: `/home/tyfon/ERP_ARTIFACTS/step3-stage-5-report.md`

## Step 4 — Live chat (stub today, design at kickoff)

- [x] All WS design deferred to this step's kickoff: scope, transport, topology, handshake — nothing is assumed before then — design: `docs/step4-ws-design.md` (decision: SSE subscriptions over the existing `/api/trpc` endpoint, same-process; no dedicated WS server — the legacy `prodServer.ts`/`wssDevServer.ts` PORT+1 pattern is retired, not ported; staging A→B→C in §8 of the doc)
- [x] Replace old `prodServer.ts` (Node http + ws WebSocketServer + tRPC `applyWSSHandler` on PORT+1) — retired, not ported: live transport is tRPC SSE subscriptions over the existing `/api/trpc` endpoint (design §4), proven end-to-end against a live server in stage B (all four §8 wire proofs: two-client fan-out, Last-Event-ID resume across a server restart, authz denial, send rate limiting). Report: `/home/tyfon/ERP_ARTIFACTS/step4-stage-b-report.md`
- [x] Ship live text chat as the first WS feature — live text chat on the stage-B SSE transport: two-pane UI (list + thread + composer), presence overlay, optimistic send with a graceful 429 path, new-conversation picker; proven end-to-end with two browser sessions (live exchange both directions, presence, optimistic reconcile, rate-limit denial). Report: `/home/tyfon/ERP_ARTIFACTS/step4-stage-c-report.md`

## Step 5 — PWA (adjudicated 2026-12-25: installability landed; SW/offline + push deferred)

> Skipped in steps 1–4: the new app ships without PWA. The legacy "PWA" is orphaned static files (`public/manifest.webmanifest` + icons, linked from no page), so there is nothing to port — step 5 builds it properly from scratch.

- [x] Decide scope at kickoff: manifest + icons (installability), service worker / offline strategy, push notifications — **DECIDED 2026-12-25: implement installability only (a); DEFER service worker/offline (b) and push (c).** Rationale: (b) an offline cache for a DB-backed app whose live surface is SSE (chat + email) needs product decisions the operator has not made (what may go stale, offline mutation semantics); a bare or naive SW would serve stale order/customer data. (c) push needs VAPID keys + a server-side subscription store and push backend — infrastructure that is out of scope with deployment/CI for the whole run. Installability does not wait on (b): Chrome dropped the service-worker requirement for install promotion (108 mobile / 112 desktop; absent from the current web.dev criteria list), so a correct manifest alone is installable. Adjudication: `docs/step5-pwa-adjudication.md`
- [x] Link the manifest from the app and generate icons from the BlueVoid logo (already in repo: `public/logo.png`, `public/bluevoid-*.png`) — **LANDED 2026-12-25:** `apps/web/public/` carries the rebranded `bluevoid-{192,384,512}x*.png` (copied from the repo-root rebrand commit `766da73e`, generated locally from the rebrand favicon source) plus a locally generated `bluevoid-maskable-512x512.png` (sharp; opaque stone-950 background, art inside the 80% safe zone — the transparent sources are NOT maskable-safe, so the legacy manifest's "any maskable" claim was not honest); `manifest.json` rewritten (it was the unlinked TanStack scaffold referencing two PNGs that never existed) and linked from the root route head together with `apple-touch-icon`. No service worker by design. Verified: 4 new unit tests + 19/19 real-Chromium dev-run checks (manifest link present sessionless + authenticated, manifest + all icons serve 200, 0 console/page/hydration errors)
- [x] Decide whether `public/notification.ogg` belongs here or to step 4 (it is the old live-notification sound) — resolved outside step 5, see the note below (kept unchecked-answer honest: the decision exists, it just is not step 5's)

> Resolved by step 2 stage 12: `public/notification.ogg` ships with the notifications panel (step 2 scope), copied into the new app.

## Step 6 — Operator-requested feature work (added 2026-12-23)

> Queued after steps 3–4 in dependency order. Google OAuth: wire behind an env flag, NEVER live-test it (ban risk). Screenshots for the operator's blog per /home/tyfon/ERP_ARTIFACTS/INSTRUCTIONS.md on every visual change.

- [x] 6.1 Seed script + varied mock data for easy manual testing, including edge cases: very long texts, dates at Unix 0 (1970-01-01), negative numbers where applicable
- [x] 6.2 Demo mode: auth without password (reuse the existing `DEMO` env flag) and automatic DB reseed every 24h
- [x] 6.3 Email client modernization — extensive written plan FIRST (committed to docs/), split into many steps, roughly one per function; covers GUI + functionality; the current implementation is limited — add all functions a modern user expects from a minimal email client; super fancy UI using shadcn components fitted to the current design; includes optional Google email OAuth behind an env flag (do not test live) — plan: `docs/step6-email-modernization-plan.md` (decision-complete; 15 implementation stages proposed in §7 for 6.4)
- [x] 6.4 Email implementation stages per the 6.3 plan (one stage per function batch, sequential; checked off when the whole plan has landed) — all 15 stages (S1–S15) landed 2026-12-25; full battery green against the closeout code (1593 pass + 14 skip, 0 failures), end-to-end acceptance run in real Chromium across BOTH Google-OAuth flag phases (OAuth fully mocked — the live-test ban held: 0 Google-domain touches), feature audit: all 24 IN rows of plan §2 implemented + reachable (5 DEFERRED + 4 REJECTED absent-or-documented). Closeout report: `/home/tyfon/ERP_ARTIFACTS/step6-email-s15-report.md` (stage reports S1b–S15 alongside).
- [x] 6.5 Shadcn component sweep: review every page (incl. live chat and the modernized email UI) and adopt newer shadcn components where they make sense — the app was built before they existed
- [x] 6.6 Comprehensive guided welcome / introduction: explain how the app works, step-by-step guide for every page (do last, after all UI changes, so it describes the final app) — landed 2026-12-25: first-run welcome dialog (client-only gate, never modal-locked) + persistent reference tour (overview + 15 page sections, every route covered), re-openable from header (desktop) and Settings (all devices); i18n en+pl (442=442 keys, structural parity test); 19 new unit tests + 42/42 real-Chromium dev-run checks (hydration/console/page errors = 0). Closeout report: `/home/tyfon/ERP_ARTIFACTS/step6-welcome-report.md`
- [x] 6.7 Operator-requested verification pass (added 2026-12-24): site-wide health check — verify that all pages render without errors and there are no errors after hydration (every route: sessionless + authenticated, console + uncaught exceptions + failed requests, hydration mismatches = real errors; fix what is safely fixable). Report: `/home/tyfon/ERP_ARTIFACTS/step6-verify-pages-report.md`
- [x] 6.8 SVG editor program (operator-requested, added 2026-12-24): local-files-only SVG editor with download — tools select/move/scale/rotate + rectangle + circle/ellipse + line, fill/stroke customization incl. opacity, canvas-size setting, download of the edited SVG; app-local shadcn primitives (NOT `@bluevoid/ui`); SVG.js v3 as the canvas library (operator binding choice); pure-TS document model behind the `useSyncExternalStore` bridge (sync path spike-proven 2026-12-24). **P2 scope revision (operator decision 2026-12-24):** zoom/pan, snapping+guides+grid, multi-select (shift-click+marquee), autosave/localStorage draft, layers panel+z-order, opacity, numeric geometry fields, path/polyline/polygon full import fidelity + shape-level editing (vertex editing deferred with a named seam); UI strings hard-coded English (i18n removed by operator decision). Plan: `docs/svg-editor-plan.md` (decision-complete; stages S0–S12 in §7). Closes only when the whole program lands (closeout stage S12 checks it). Reports: `/home/tyfon/ERP_ARTIFACTS/step6-svg-plan-report.md`, `/home/tyfon/ERP_ARTIFACTS/step6-svg-plan-p2-report.md`
- [x] 6.9 App-wide keyboard shortcuts (operator-requested, added 2026-12-25): shortcuts for the most obvious actions in the whole application — section navigation, new-entity creation, save/submit, search focus, plus a discoverable cheat-sheet surface. Shared app-level layer following the SVG editor's pure-handler pattern (typing guard, scoped coexistence with the editor canvas shortcuts). Report: `/home/tyfon/ERP_ARTIFACTS/step6-shortcuts-report.md`
- [x] 6.10 Operator-requested script ergonomics (added 2026-12-24): (a) revise the root scripts and add "alias scripts" in the main (root) package.json so the user can easily run the app's dev server, build and test from the repo root without knowing the workspace layout — aliases delegate to the workspace scripts, plus the natural adjacent ones the audit shows (e.g. preview); (b) change pnpm's minimum package age to 7 days (minimumReleaseAge in pnpm-workspace.yaml, minutes — 10080; verified against installed pnpm 12.30.1: frozen + normal install stay green, too-new versions refused); (c) add npm-check-updates as a root devDependency with update scripts covering all packages in the repo, honoring the age limitation (ncu writes the manifest ranges; pnpm enforces the 7-day floor at resolution — ncu itself has no age awareness). Report: `/home/tyfon/ERP_ARTIFACTS/step6-scripts-report.md` — **LANDED 2026-12-25:** (a) root aliases: `dev` now delegates explicitly to `@bluevoid/web` (was recursive-by-accident), `preview` added; `build`/`test`/`lint`/`typecheck` kept as recursive delegations; every alias proven from the repo root (dev serves :3000, preview serves :4173, build/lint/typecheck exit 0, test = **1464 pass + 173 skip** = baseline). (b) `minimumReleaseAge: 10080` (MINUTES — verified unit + read-back via `pnpm config get` on 12.30.1); measured surprise: pnpm 12 re-applies the floor to EVERY lockfile entry on every install (frozen included), so the 36 too-young entries (published 2026-12-18..21, pre-floor, battery-tested) are grandfathered via `minimumReleaseAgeExclude` (exact name@version pins); `--frozen-lockfile` + plain install proven green, lockfile untouched; scratch proof: vite@8.4.6 (1.3d) refused `ERR_PNPM_NO_MATURE_MATCHING_VERSION`, dayjs@1.11.12 + vite@8.4.4 (10d) accepted. (c) npm-check-updates 23.1.1 root devDep + `update:check` (`ncu -w`, proven: exit 0, all 26 manifests) + `update:packages` (`ncu -w -u && pnpm install`, added NOT run — no upgrades this stage); correction: ncu 23.x IS age-aware — it reads minimumReleaseAge from pnpm-workspace.yaml and proposes only mature versions ("[cooldown]" annotations), so the floor is enforced twice (ncu proposals + pnpm resolution). No visible UI change (manifests/config only). Report: `/home/tyfon/ERP_ARTIFACTS/step6-scripts-report.md`
- [x] 6.11 Operator-requested auth base URL for LAN debugging (added 2026-12-25): auth-generated absolute URLs (magic-link email URLs, Discord redirect_uri, Google-email-OAuth redirect base) all derive from BETTER_AUTH_URL — better-auth builds them from context.baseURL (magic-link plugin: realBaseURL.origin). Point BETTER_AUTH_URL at the LAN address (http://192.168.1.115:3000) so those URLs/redirects are reachable from other devices; audit related absolute-URL constructions; adjudicate the 93acf783 trustedOrigins change (kept as the localhost-compat mechanism — with a LAN-IP baseURL, localhost auth POSTs would otherwise 403) — **LANDED 2026-12-25:** `.env` (gitignored, local) `BETTER_AUTH_URL="http://192.168.1.115:3000"`; BETTER_AUTH_TRUSTED_ORIGINS repointed to `http://localhost:*,http://127.0.0.1:*` (the 93acf783 mechanism KEPT, now serving the opposite direction — localhost keeps working against a LAN-IP baseURL; the redundant 192.168 wildcard removed). Related bug found + fixed in code: the dev server bound `[::1]` only (vite 8 default `localhost` resolves to IPv6 here), making the app unreachable from LAN devices — `server: { host: true }` added to apps/web/vite.config.ts (dev AND preview now bind all interfaces; the operator's previous server had been 0.0.0.0, this makes it deterministic). Audit: no hardcoded localhost elsewhere — magic-link email URLs derive from context.baseURL (plugin `realBaseURL.origin`), Discord redirect_uri and the Google-email-OAuth base derive from BETTER_AUTH_URL (request-origin fallback), VerifyRequestPage shows the request Host header. erp-pg had been stopped externally (smart-shutdown 15:57) — restarted; it keeps dying between sessions, worth watching. Verified live on :3000: signin 200 via LAN IP; magic-link send via LAN origin 200 {status:true}; verify GET 302 → http://192.168.1.115:3000/; session cookie then GET /erp/task 200; localhost origin still trusted (200); untrusted origin still 403.
