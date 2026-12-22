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

- [ ] Build out `packages/ui` from the shadcn base (reference: `charger-configurator` — new-york style, Tailwind 4 CSS variables, lucide icons)
- [ ] Do NOT blindly overwrite existing components — most differ from the shadcn base; overwrite only if functionality is preserved
- [ ] The only acceptance criterion is **functionality** — the look may change
- [ ] `packages/test-pages`: one page per component (charger-configurator `/test` pattern), including newer shadcn components and custom ones (ColorPicker, MultiSelect, DisplayCell, Pagination…); imported dev-only
- [ ] Component tests (vitest + jsdom already configured); today zero component tests exist
- [ ] Heavy client deps carried over as needed: react-spreadsheet, tiptap, quagga2, react-webcam, svg.js

## Step 4 — Live chat (stub today, design at kickoff)

- [ ] All WS design deferred to this step's kickoff: scope, transport, topology, handshake — nothing is assumed before then
- [ ] Replace old `prodServer.ts` (Node http + ws WebSocketServer + tRPC `applyWSSHandler` on PORT+1)
- [ ] Ship live text chat as the first WS feature

## Step 5 — PWA (skipped for now)

> Skipped in steps 1–4: the new app ships without PWA. The legacy "PWA" is orphaned static files (`public/manifest.webmanifest` + icons, linked from no page), so there is nothing to port — step 5 builds it properly from scratch.

- [ ] Decide scope at kickoff: manifest + icons (installability), service worker / offline strategy, push notifications
- [ ] Link the manifest from the app and generate icons from the BlueVoid logo (already in repo: `public/logo.png`, `public/bluevoid-*.png`)
- [ ] Decide whether `public/notification.ogg` belongs here or to step 4 (it is the old live-notification sound)