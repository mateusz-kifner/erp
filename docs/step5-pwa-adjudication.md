# Step 5 — PWA adjudication (2026-12-25)

The kickoff note said step 5 "builds it properly from scratch" because the legacy
"PWA" (`public/manifest.webmanifest` + icons at the repo root) was orphaned —
linked from no page. This document is the scope decision the step owed, the
decision's rationale, and the named seams a future PWA stage would build on.

## The app as it stands (assessment inputs)

- TanStack Start SSR app (`apps/web`), authenticated ERP screens client-rendered.
- Live transport: tRPC **SSE subscriptions** over `/api/trpc` (step 4) — chat and
  email events stream over a long-lived connection; resume uses `Last-Event-ID`.
- All business data is DB-backed (Postgres/Drizzle); there is no local data copy.
- Demo mode (`DEMO=true`) reseeds the DB; sessions are cookie-based (better-auth).
- Deployment / CI / CD are **out of scope for the whole run** (TODO header rule).

## The three candidates, assessed separately

### (a) Manifest + icons + link — installability ("add to home screen")

Cheap, self-contained, and the repo already carries the assets: the rebrand
commit `766da73e` generated `bluevoid-{192,384,512}x*.png` locally from the
rebrand favicon source, and `apps/web/public/logo.png` is byte-identical to the
root logo. The one honest gap: those PNGs have **transparent backgrounds**
(verified: corner alpha 0), so they are not maskable-safe as shipped — the
legacy manifest's `"purpose": "any maskable"` on the 192px icon was a claim
the artwork does not support. A maskable variant can be generated locally
(sharp is in the repo's dependency tree) with an opaque background and the
art inside the 80% safe zone.

Installability is real **without** a service worker: Chrome removed the
fetch-handler requirement for menu installs in 108 (Android) / 112 (desktop),
the current web.dev install-criteria list has no service-worker entry, and
iOS "Add to Home Screen" reads the manifest + `apple-touch-icon` only. So (a)
delivers true installability on its own.

The app also had an *unlinked* scaffold `apps/web/public/manifest.json`
("Create TanStack App Sample") referencing two PNGs (`logo192.png`,
`logo512.png`) that never existed — a latent broken file, replaced here.

**Verdict: implement now.**

### (b) Service worker / offline strategy — DEFER

What would it cache? The shell's hashed build assets are cacheable, but the
value of an installed app is the data — and every screen reads DB-backed
state that changes server-side, with live SSE as the freshness signal. An
offline or precache-first strategy for orders/customers/tasks/chat would show
**stale business data with no staleness UI**, and offline mutations would need
a queue/reconcile design that is a product decision, not an engineering one.
Chrome's own guidance is blunt about the alternative: an installed app
without a real offline experience shows the browser's generic offline page,
which "feels broken"; an empty fetch handler is pure cost. The operator has
made no decision about which screens may go stale, what offline mutation
semantics should be, or how updates should propagate (skipWaiting vs prompt).

**Verdict: defer.** Not a technical gap — an unmade product decision.

### (c) Push notifications — DEFER

Web push needs: a VAPID keypair (secret management), a server-side
subscription store (a table + tRPC router), a push-sending backend
(`web-push`-style) wired to a trigger source, and — first — a registered
service worker (push is delivered through one), i.e. (b) as a prerequisite.
All of that is server infrastructure, and deployment/CI is out of scope for
the whole run. The in-app notifications panel (step 2) + SSE already cover
the live-attention use case while the app is open.

**Verdict: defer.**

## Decision

**Implement (a); defer (b) and (c) with the rationale above.** Recorded in the
TODO.md Step 5 boxes (the boxes are the decision) and in the commits.

## What landed

- `apps/web/public/bluevoid-{192,384,512}x*.png` — copied from the repo root's
  rebrand icons (generated locally in `766da73e`; no external services).
- `apps/web/public/bluevoid-maskable-512x512.png` — generated locally with
  sharp from `bluevoid-512x512.png`: opaque `#0c0a09` (stone-950, the app's
  dark shell) background, art at 66% centered (inside the 80% safe zone).
- `apps/web/public/manifest.json` — rewritten: `name`/`short_name`
  "BlueVoid ERP" (the operator's rebrand values), `id`/`start_url`/`scope`
  `/`, `display: standalone`, `theme_color: #1c1917` (stone-900 header
  chrome), `background_color: #0c0a09`, four icon entries (three `any` + one
  honest `maskable`).
- `apps/web/src/routes/__root.tsx` — root head links `rel=manifest`
  (`/manifest.json`) + `rel=apple-touch-icon`; comment records that the
  absence of a service worker is deliberate.
- `apps/web/src/pwa-manifest.test.ts` — 4 tests pinning the contract:
  Chrome's required members, 192+512 icons, every declared icon exists on
  disk, a maskable entry is declared.

## Verification

- Battery (repo root, Node 22): `pnpm install` ✓ · `@bluevoid/db` dist
  rebuilt (landmine defused) ✓ · `pnpm typecheck` exit 0 ✓ · `pnpm lint`
  0 errors / 13 warnings (= baseline) ✓ · `pnpm test` **1464 pass + 173
  skip** (baseline 1460+173, +4 new) exit 0 ✓ · `pnpm build` exit 0 ✓.
- Real-Chromium dev-run (`/tmp/opencode/step5-pwa-devrun.mjs`, harness not
  committed): **19/19 PASS** — manifest + apple-touch-icon links present in
  the served document (sessionless and authenticated `/erp/task`),
  `/manifest.json` 200 + parses + required members, all four icons serve
  200 `image/png`, **no service worker registered** (the defer-(b) decision
  proven live), 0 console errors / 0 page errors / 0 hydration mismatches
  (the 6.7 bar).
- Screenshots: none. The manifest link is an invisible `<head>` entry and the
  install prompt is browser/engagement-gated — no visible surface lands
  (recorded per `/home/tyfon/ERP_ARTIFACTS/INSTRUCTIONS.md`).

## Future PWA stage — the named seams

**(b) offline / service worker**, when the operator makes the product calls:

- Registration seam: a client-side plugin mounted in the `/erp` shell (the
  welcome-guide provider's mount point is the precedent), not the root
  document — keeps the sessionless/auth pages SW-free if desired.
- Cache policy split: precache hashed build assets only; NEVER cache
  `/api/trpc` (SSE + mutations) or DB-backed query results. Any data
  persistence is an IndexedDB layer with explicit staleness UI, a product
  decision first.
- Offline mutations: queue + reconcile design against tRPC — unbuilt, and
  the SSE `Last-Event-ID` resume interaction with SW lifecycle (cache
  updates vs open streams) needs a design pass.
- Update flow: prompt-based (not silent skipWaiting) so a reload never
  yanks the operator mid-edit.
- `vite-plugin-pwa` is the obvious tooling candidate but is NOT adopted here
  (nothing to precache yet; adopting it now would ship an empty shell SW —
  pure cost per Chrome's own guidance).

**(c) push**, after (b):

- VAPID keys via env (secret management out of scope → deferred).
- Subscription store: new table in `packages/db` + a small tRPC router
  (the feature-package pattern from step 2 applies).
- Trigger source: the SSE fan-out point in the chat/email servers already
  knows "something happened to a user" — push subscribes there, no new event
  pipeline needed.
- Client: permission request flow behind an explicit user action + i18n copy
  (en/pl) for notification strings.