# Step 6 — Shadcn component sweep (TODO 6.5) — Stage A: audit + adoption plan

> **Status:** plan complete (docs-only; NO component changes in this stage). 2026-12-25, branch `new_2026`, base HEAD `fb81d37d`.
> **Stage A of 2.** This document is the decision-complete plan Stage B applies. Stage B lands the adoption in batches (§7), closes TODO 6.5, and captures the screenshots (§7.6). The 6.5 box stays UNCHECKED in this commit.
> This document closes nothing and opens nothing in TODO.md; it answers TODO 6.5's "review every page (incl. live chat and the modernized email UI) and adopt newer shadcn components where they make sense — the app was built before they existed."
> Format precedents: `docs/step6-email-modernization-plan.md`, `docs/svg-editor-plan.md`. Every claim about the current component stack is evidence-backed (file:line cites, installed-dist/lockfile cites, or registry fetches recorded in §1.4 with dates). Operator asleep — every decision below is recorded with its rationale; §8 lists the risks with best-judgment defaults.

## 0. Decisions at a glance

| Area | Decision |
|---|---|
| Dialect reconciliation (§6) | **Unify the shipped app on app-local `@/components/ui` (the Radix dialect). KEEP `@bluevoid/ui` as-is** — the dev-only `/test` catalog + future-sub-app reference. apps/web is NOT migrated to `@bluevoid/ui` (rejected: rewrite for zero functional gain); `@bluevoid/ui` is NOT retired (it has 316 tests + 51 test pages + the TODO's "future sub-apps" purpose). New components land in `apps/web/src/components/ui` only; mirroring into `@bluevoid/ui` is deferred until a sub-app consumes it (recorded seam). |
| Where new components come from (§6.2) | The live shadcn registry (CLI 4.24.1, `apps/web/package.json:107`), **`radix-vega` style variants** — fetched per-item from `https://ui.shadcn.com/r/styles/radix-vega/<name>.json` and hand-adapted (§6.3 adaptation rules). NOT `npx shadcn add`: the app's `components.json` style is `base-vega` (Base UI-based), and the CLI would also pull each component's registry dependencies — overwriting the legacy `Button` with a Base UI rewrite (regression across 76 call sites). Manual fetch+adapt is deterministic and keeps one primitive family. |
| Adopt — new components (4) | **`attachment`** (email compose chips + reading-pane cards), **`bubble`** (chat `MessageItem`), **`kbd`** (the 6.9 cheat-sheet dialog), **`toggle-group`** (the calendar month/week mode toggle — also fixes its missing accessible names). |
| Adopt — component fix (1) | **`Button` hardening**: the S15-recorded latent `asChild` bug (fix sketch: `step6-email-s15-report.md` §5) + additive `icon-xs`/`icon-sm`/`icon-lg` sizes so registry components compose against the app's Button. |
| Adopt — primitive swaps + a11y (4) | `ApiListSearch` raw input → `Input` (7 list pages + warehouse); `TasksPage` search input → `Input`; global-`Search` result rows → keyboard-accessible (clickable-div gap); dead-file removal (`EmailList`/`EmailFolderTree`/`EmailViewApi` — the S12 follow-up, now due). |
| Keep (settled surfaces) | The email GUI's app-local source choice (its plan's decision, `step6-email-modernization-plan.md` §4.3 — no strong justification to revisit); the SVG editor entirely (operator-settled: app-local primitives + hard-coded English); chat's two-pane/listbox pattern; all legacy chrome (Header/Navigation/MultiTabs/Workspace); the Editable system; Spreadsheet; the scanner; auth/settings pages; `/test` pages. |
| Reject (28 candidates) | Every other catalog/new component — per-component rationale in §3/§4. Headlines: `message`/`message-scroller` (chat restructure, `@shadcn/react` dep), `toast` (sonner is established + tested), `empty`/`spinner`/`field`/`input-group`/`button-group` (churn without a gap), `chart`/`combobox`/`breadcrumb`/`sidebar`/`calendar`/`form` (no consumer or different purpose). |
| Staging (§7) | 5 batches (B1 foundation → B2 chat → B3 email attachments → B4 search surfaces + cheat-sheet → B5 calendar + gallery + hygiene), each landing battery-green with per-batch verification + screenshot obligations. |
| i18n (§7.5) | One addition: `month_view`/`week_view` (en+pl) for the calendar toggle's accessible names. No other batch introduces user-visible strings; no i18n behavior changes. |
| Counts | 53 adjudicated rows: **ADOPT 15 · KEEP 8 · REJECT 30** (§3/§4/§5; the 4 component adoptions are applied through 5 page-level ADOPT rows — counted once each in their table). |

## 1. Evidence: the component dialects today

### 1.1 apps/web — the app-local set (what ships)

- **Inventory:** 41 top-level modules in `apps/web/src/components/ui/` + the custom **ColorPicker kit** (`ColorPicker/`: `InputColor`, `ColorArea`, `HueSlider`, `AlphaSlider`, `ColorSwatches`, `useColor` + `colors.json`) = 47 `.tsx`/json files (verified: `find components/ui -name "*.tsx" | wc -l` → 47). App-specific customs live beside them: `DisplayCell`, `DisplayCellExpanding`, `Pagination`, `RefetchButton`, `SimpleTooltip`, `Wrapper`.
- **Provenance — legacy ports, not CLI-generated:** every primitive was added by the port commits `ef681097` (2026-12-21, "port the shared ERP client shell and UI component library"), `2e1bd817` (stage-F additions), `29700a56` (Wrapper) — NOT by `npx shadcn add`. The set equals the legacy `src/components/ui/` (43 top-level files) **minus `MultiSelect.tsx` and `Sonner.tsx`** (both intentionally not ported; verified by directory diff). The legacy `Button`'s `leftSection`/`rightSection` extension (`src/components/ui/Button.tsx:42,64`) is carried verbatim — and is the source of the `asChild` bug (§5 row 1).
- **Primitive library: Radix, exact-pinned.** `apps/web/package.json` pins individual `@radix-ui/react-*` packages at exact versions (e.g. `react-slot: 1.1.0` :60, `react-toggle: 1.1.0` :63); primitives import them directly (`Button.tsx:1`, `Select.tsx:2`, `Dialog.tsx:1`). Styling util: `cn` from `@/utils/cn` (clsx + tailwind-merge). Theming: Tailwind 4 + `shadcn/tailwind.css` + the app's oklch token set (`src/styles.css:1-9`).
- **The declared style is NOT what ships.** `apps/web/components.json:3` declares `"style": "base-vega"` (from scaffold `e88965c7`, preset `bJfEYdKS`), and the deps carry the Base UI runtime — `@base-ui/react: 1.10.0` (:17) and `cn: 0.5.2` (:93) — but **zero source files import `@base-ui/react`** (verified: `grep -rn "@base-ui/react" apps/web/src` → empty; repo-wide the only hits are `apps/web/package.json` itself and the CLI dist). The scaffold's style declaration is inert relative to the shipped Radix primitives. This is the root dialect fact the sweep must respect: **the app's live dialect is Radix + legacy-new-york styling, regardless of the components.json string.**
- **Usage weight (verified aggregate across `routes/` + `page-components/` + `components/`):** Button ×76, Label ×28, Dialog ×18, Input ×16, Card ×11, DropdownMenu ×9, RefetchButton ×8, Tooltip/Skeleton/Select/Popover/AlertDialog ×7 each, Separator/Avatar ×6, DisplayCell ×5, Command/Checkbox ×4, Textarea/Switch/Sheet/Pagination/DisplayCellExpanding ×3, Slider/ScrollArea/Progress/Badge/Accordion ×2, and 1 each for Wrapper/Toggle/Tabs/Table/Resizable/RadioGroup/HoverCard/Drawer/ContextMenu/Collapsible/Carousel/AspectRatio/Alert. Eight primitives are gallery-only (no shipped-page consumer): Toggle, Drawer, Carousel, AspectRatio, Alert, Collapsible, HoverCard, RadioGroup, Tabs (all demoed at `/erp/settings/shadcn` only).

### 1.2 packages/ui — `@bluevoid/ui` (the reference catalog, dev-only)

- **Inventory:** 46 base modules (README inventory: ported from `charger-configurator`, shadcn **new-york** style, Tailwind 4 CSS variables, tabler icons) + customs (ColorPicker kit ×6, `DisplayCell`, `DisplayCellExpanding`, `MultiSelect`, `SimpleTooltip`, `use-color-scheme`) = 50 top-level `.tsx` + the color-picker dir (verified `ls | grep -v test | wc -l` → 50). 316 component tests (`packages/ui` battery line, §9).
- **Consumers: dev-only.** The only consumer chain is `apps/web` (devDependency `@bluevoid/test-pages`) → `packages/test-pages` (51 test pages, one per component, `packages/test-pages/src/registry.tsx`) → the DEV-gated `/test` routes (`apps/web/src/routes/test/route.tsx` — production throws `notFound()`; the lazy imports are statically folded out of prod bundles). **`apps/web/src` has ZERO `@bluevoid/ui` imports** (verified grep) — the standing architecture decision from Steps 1–4 holds: the shipped UI is entirely app-local.
- **Known dialect friction (recorded, load-bearing for §6):** `@bluevoid/ui`'s Radix deps use `^1.1.x` ranges that drifted above the app's exact pins; Vite's dep optimizer keys prebundled deps by package NAME, so a newer copy can win for every importer while SSR resolves the pinned copy — the popover 1.4.x-vs-1.1.x `aria-controls` split caused one hydration mismatch per `/erp` page (`Navigation.tsx:153`). Mitigation: the `dedupe` list in `apps/web/vite.config.ts:11-24` (comment records the full story). Any future `@bluevoid/ui` ↔ apps/web coexistence must keep that dedupe honest.
- **API divergence from the app's set:** `packages/ui`'s Button is the standard shadcn shape (`asChild` only, no `leftSection`/`rightSection` — verified `packages/ui/src/components/ui/button.tsx`), its `Pagination` is the reference's custom mantine-backed control, its `sonner.tsx` drops the `next-themes` coupling for framework-agnosticism. A migration would touch every import + the theme entry (`theme.css` vs `styles.css`) — see §6.

### 1.3 Legacy `src/` (the port source — untouched, reference only)

The legacy app's `src/components/ui/` (43 top-level files incl. `MultiSelect.tsx` + `Sonner.tsx`) is the source the app-local set was ported from. Per the workflow rule, legacy files are NOT modified by this sweep. The legacy surface matters for two audit facts: the `Button` section-guard shape (the asChild bug's origin) and the dead email components' styling (§5 row 10).

### 1.4 The shadcn CLI + the live registry (verified 2026-12-25)

- **CLI:** `shadcn@4.24.1` is an `apps/web` dependency (`package.json:107`, unchanged since scaffold `e88965c7` — `git log -S'"shadcn":'` shows one commit). The CLI dist (`node_modules/.pnpm/shadcn@4.24.1.../dist/index.js`) confirms: version `4.24.1`; init offers a **base component-library choice** (`base` = Base UI "Recommended", `aria`, `ui-sdk`, `radix`) + 8 presets (nova/**vega**/maia/lyra/mira/luma/sera/rhea); registry items are fetched per style as `styles/${style}/${name}.json`.
- **Registry endpoints (fetched live, recorded):**
  - `https://ui.shadcn.com/r/index.json` → **65 `registry:ui` items** (full list in §3/§4 column "catalog").
  - `https://ui.shadcn.com/r/styles/index.json` → only `[new-york, default]` (a limited/legacy axis — recorded; the style paths below are the real surface).
  - `https://ui.shadcn.com/r/styles/base-vega/button.json` → **Base UI-based** Button (`@base-ui/react/button` + `cn` from the npm `cn` package; new size set `default h-9 / xs h-6 / sm h-8 / lg h-10 / icon size-9 / icon-xs size-6 / icon-sm size-8 / icon-lg size-10`).
  - `https://ui.shadcn.com/r/styles/radix-vega/button.json`-style paths serve the **Radix** family (verified for `empty`, `attachment`, `kbd`, `bubble`, `message`, `toggle-group` — all fetched and inspected; contents summarized where load-bearing in §3/§4).
  - **Both style families exist for the whole catalog** — `base-vega` (Base UI) and `radix-vega` (Radix). The app's dialect matches `radix-vega`; §6.2 records why Stage B fetches from there.
- **New since the app was built (20 components in the catalog that exist in NEITHER dialect):** `attachment, bubble, button-group, chart, code-block, combobox, direction, empty, field, input-group, item, kbd, marker, message, message-scroller, native-select, questionnaire, spinner, toast, trace`.
- **Catalog gaps (in `@bluevoid/ui`, missing from apps/web):** `breadcrumb, calendar, form, input-otp, menubar, multi-select, navigation-menu, pagination (upstream variant), sidebar, sonner (wrapper), toggle-group, use-color-scheme`. The 51 `/test` pages already demonstrate these — they are the in-repo catalog of "what exists" the kickoff points at.
- **Fetched-variant notes (load-bearing for the adaptation rules §6.3):** `radix-vega/attachment` imports `Slot` from the `radix-ui` UMBRELLA package and `Button` from `@/registry/radix-vega/ui/button` (its `AttachmentAction` defaults to `size="icon-xs"`); `radix-vega/bubble` imports `Slot` from `radix-ui`; `radix-vega/toggle-group` imports `ToggleGroup` from `radix-ui` + `toggleVariants` from the toggle regdep (the app's `Toggle.tsx:45` already exports `toggleVariants` — verified); `radix-vega/kbd`, `radix-vega/message`, `radix-vega/empty` are pure (`cva` + `cn`, no primitive imports).

### 1.5 The page surface (what the sweep reviews)

41 route files (`apps/web/src/routeTree.gen.ts` + `find routes -name "*.tsx"`): 35 page routes + 4 layouts (`__root`, `auth`, `erp`, `test/route`) + 2 dev-only `/test` routes; plus 5 API server routes (not pages). Bodies live in 119 `page-components/**` files + shared `components/{layout,ApiList,Spreadsheet,editable,Flags}`. Full survey: §2.

## 2. Page survey — every route, its primitives, its hand-rolled surface

Aggregates and per-file primitive maps were generated by grep over `routes/` + `page-components/` + `components/` (method recorded; the table is the complete enumeration — no page skipped). "Verdict" points at the adjudication row (§3/§4/§5) or KEEP.

### 2.1 Root, layouts, auth

| Route | Body | Primitives today | Hand-rolled / legacy notes | Verdict |
|---|---|---|---|---|
| `/` | `routes/index.tsx` inline | Button | scaffold-stub content ("Project ready!"), language switcher | KEEP — content/rebrand is outside a component sweep; observation recorded (§5 row 19) |
| `/__root` | `routes/__root.tsx` | – | – | KEEP |
| `/auth` (layout) | `routes/auth.tsx` | – | legacy `LayoutAuth` port (theme-init) | KEEP |
| `/auth/signin` | `SigninPage` | Button, Input | established form | KEEP |
| `/auth/signin-redirect` | `SignInRedirectPage` | – | loading interstitial | KEEP |
| `/auth/verify-request` | `VerifyRequestPage` | – | magic-link sent state | KEEP |
| `/auth/error` | `AuthErrorPage` | Button | – | KEEP |
| `/erp` (layout) | `routes/erp.tsx` | Tooltip | mounts sonner `Toaster` + `ShortcutsProvider` + `TooltipProvider`; legacy chrome | KEEP — `Navigation.tsx:153` hydration mismatch is a pre-existing recorded follow-up (S12), not sweep scope |

### 2.2 ERP pages (ported feature set)

| Route | Body | Primitives today | Hand-rolled / legacy notes | Verdict |
|---|---|---|---|---|
| `/erp/` | inline redirect | – | interstitial → `/erp/task` | KEEP |
| `/erp/barcode/scanner` | `Scanner` | – | react-webcam + quagga2 | KEEP (§5 row 18) |
| `/erp/calendar` | `calendar.tsx` + `CalendarCell/Month/Week` | Button | hand-rolled dayjs grid (fine — event calendar, §4 row 22); **month/week toggle = hand-rolled icon buttons, no `aria-pressed`, off-token `bg-sky-700/25` active (`calendar.tsx:73-93`)** | **ADOPT** — `toggle-group` + accessible names + i18n (§5 row 6) |
| `/erp/chat`, `/erp/chat/$conversationId` | `ChatPage`, `ConversationList`, `ConversationThread`, `MessageItem`, `ChatComposer`, `NewConversationDialog` | Avatar, Button, Skeleton, RefetchButton, Command, Dialog, Input, Textarea | **`MessageItem` hand-rolled bubble divs (`MessageItem.tsx:33-58`)**; list rows are raw `<button>` listbox rows (intentional); composer + picker established | **ADOPT** — `bubble` → `MessageItem` (§5 row 2); rest KEEP |
| `/erp/customer`, `/$id` | `CustomersPage`, `CustomerList`, `CustomerEditable`, `CustomerAddModal`, `CustomerAvatar` | Button, Dialog, AlertDialog, DropdownMenu, RefetchButton | ApiList table (Table primitive via `ApiListTable`) | KEEP (ApiListSearch swap is global — §5 row 7) |
| `/erp/expense`, `/$id` | `ExpensePage`, `ExpenseList`, `ExpenseEditable`, `ExpenseAddModal` | Button, Dialog, AlertDialog, DropdownMenu, RefetchButton | ApiList | KEEP |
| `/erp/global-properties`, `/$id` | `GlobalPropertiesPage/List/Editable/AddModal` + `Flags` | Button, Dialog, AlertDialog, DropdownMenu, Switch, Select | – | KEEP |
| `/erp/order`, `/$id` | `OrdersPage`, `OrderList`, `OrderEditable`, `OrderAddModal`, `OrderCustomerView`, `OrderProductionView`, `OrderMessagesView` | Button, Card, Label, Separator, RefetchButton, DropdownMenu, Accordion, Dialog | `OrderMessagesView` consumes the LIVE `EmailView` (verified import `OrderMessagesView.tsx:18`) | KEEP |
| `/erp/product`, `/$id` | `ProductsPage`, `ProductList`, `ProductEditable`, `ProductAddModal`, `ProductAvatar` | Button, Dialog, AlertDialog, DropdownMenu, RefetchButton | – | KEEP |
| `/erp/task`, `/$id` | `TasksPage`, `TaskView` | Button, Pagination, Wrapper | **search = raw `<input>` with legacy `rounded-full`/`border-gray-400`/`focus:border-sky-600` classes (`TasksPage.tsx:131-135`)**; sort button carries legacy className (`:121`) | **ADOPT** — search → `Input` (§5 row 8); sort-button className REJECT (churn, §5 row 20) |
| `/erp/user`, `/$id` | `UsersPage`, `UserList`, `UserEditable`, `UserAddModal` | Button, Dialog, AlertDialog, DropdownMenu, RefetchButton | – | KEEP |
| `/erp/warehouse` | inline `ApiList` | (Table, Checkbox, Skeleton, Button, Select, ScrollArea via ApiList) | – | KEEP (ApiListSearch swap global) |

### 2.3 Email surface (the modernized GUI + legacy leftovers)

| Route | Body | Primitives today | Hand-rolled / legacy notes | Verdict |
|---|---|---|---|---|
| `/erp/email` | `EmailRoute` + dead `EmailSendModal` + `Workspace` | Button, Dialog | the dead send-modal is KEPT deliberately (fidelity decision recorded in `routes/erp/email/index.tsx:25-31`; import at `:11`) | KEEP (§5 row 21) |
| `/erp/email/$user` | inline interstitial | – | loading → redirect | KEEP |
| `/erp/email/$user/$mailbox` | `EmailClientPage` (Sheet) + `EmailSidebar`, `EmailListPane`, `EmailReadingPane`, `EmailBulkBar`, `EmailThreadSection`, `EmailCompose`, `EmailComposeEditor`, `EmailSyncPanel` | Sheet, Avatar, Button, Checkbox, Input, Skeleton, Dialog, DropdownMenu, Progress, Separator | sidebar/folder rows = raw `<button>` listbox rows (intentional); **compose attachment chips hand-rolled (`EmailCompose.tsx:680-711`)**; **reading-pane attachment cards hand-rolled (`EmailReadingPane.tsx:472-510`)**; sr-only file input (`:721`, intentional); `bg-black/5`·`bg-white/10` tints (approved look) | **ADOPT** — `attachment` → chips + cards (§5 rows 3-4); rest KEEP (§5 rows 12-13) |
| `/erp/email/$user/$mailbox/$uid` | same `EmailClientPage` (deep link) | (as above) | (as above) | **ADOPT** — same |
| (dead files) | `EmailList.tsx`, `EmailFolderTree.tsx`, `EmailViewApi.tsx` | – | **comment-only references** (verified: `routes/erp/email/$user/$mailbox/index.tsx:43`, `EmailSidebar.tsx:6`, `EmailReadingPane.tsx:4,90,147`); the S12 follow-up ("dead-component cleanup once S13–S15 confirm no imports remain") is now due — S15 confirmed | **ADOPT** — removal (§5 row 10) |

### 2.4 Settings, SVG editor, dev surfaces, shared chrome

| Route / surface | Body | Primitives today | Hand-rolled / legacy notes | Verdict |
|---|---|---|---|---|
| `/erp/settings` | `SettingsPage` | Button, Select | – | KEEP |
| `/erp/settings/colors` | `ColorsPage` | Button (+ColorPicker kit) | – | KEEP |
| `/erp/settings/editable` | `EditablePage` | Card (+Editable system) | – | KEEP |
| `/erp/settings/email-credentials` | `EmailCredentialsPage` | Button, Checkbox, Input, Label, Select, Textarea | **raw `<table>` (`EmailCredentialsPage.tsx:237`)** | REJECT table swap — fresh S15 surface, approved shots, simple table works (churn; §5 row 14) |
| `/erp/settings/shadcn` | `ShadcnPage` + 37 `Test*` demos | every gallery primitive | the app's component showcase (step-3 pattern); `TestCombobox` demos a hand-rolled Command+Popover combobox | **ADOPT** — extend with demos for the 4 adopted components (§5 row 11) |
| `/erp/settings/tests` | `TestsPage` | Card (+EditableArray) | – | KEEP |
| `/erp/svg-editor` | `SvgEditorPage` + `Toolbar/PropertiesPanel/LayersPanel/CanvasSizeControls/SvgCanvas/Announcer` | Button, Input, Label, Select, Slider, Popover, Tooltip, Separator | **operator-settled**: app-local primitives + hard-coded English (`svg-editor-plan.md` §0/§5.2); Toolbar's raw `<input>` is the hidden file input (intentional) | KEEP — settled, NOT re-opened |
| `/test`, `/test/`, `/test/$component` | `@bluevoid/test-pages` (51 pages) | `@bluevoid/ui` dialect | DEV-only catalog; prod 404s | KEEP — no mirroring of new components (§6.4) |
| Header chrome | `components/layout/{Header,Search,Notifications}.tsx` | Button, Popover, Dialog, Input | **global-`Search` result rows are clickable `<div>`s — no keyboard access (`Search.tsx:99-125`)**; `text-gray-800` off-token | **ADOPT** — accessible result rows (§5 row 9); trigger/chrome KEEP |
| ApiList | `components/ApiList/*` | Table, Checkbox, Skeleton, Button, Select, ScrollArea | **`ApiListSearch` raw `<input>` with `focus:border-sky-600`/`text-gray-500` (`ApiListSearch.tsx:16-22`)** — consumed by 7 list pages + warehouse (verified: `ApiList.tsx:17,139` + list-page imports) | **ADOPT** — input → `Input` (§5 row 7) |
| Editable system | `components/editable/*` (20 files) | DisplayCell family + raw inputs in cells | the legacy inline-edit system — deeply integrated, proven | KEEP (§5 row 18) |
| Spreadsheet | `components/Spreadsheet/*` | ScrollArea + react-spreadsheet | proven grids | KEEP |
| Navigation / MultiTabs / Workspace / ColorPicker / app customs | `components/layout/Navigation`, `MultiTabs`, `Workspace`, `ui/ColorPicker`, `RefetchButton`, `Wrapper`, `DisplayCell*`, `SimpleTooltip`, `Pagination` | – | legacy gradient rail, tab strip, custom kits | KEEP (§5 rows 17, 19) |

## 3. Adjudication A — the 20 new upstream catalog components

Verdicts against the operator's bar ("where they make sense — not change for change's sake"). "Variant" = `radix-vega` availability (all fetched/inspected 2026-12-25 unless noted).

| # | Component | Verdict | Rationale |
|---|---|---|---|
| A1 | `attachment` | **ADOPT** | The email compose chips + reading-pane cards are hand-rolled duplicates of exactly this component (icon/image media, title/description, actions, `idle|uploading|processing|error|done` states, token-styled dark-mode-free). radix-vega variant fetched; adaptation rules §6.3. Pages: compose overlay + reading pane (§5 rows 3-4). |
| A2 | `bubble` | **ADOPT** | Chat's hand-rolled bubble (`MessageItem.tsx:33-58`) maps 1:1 (own=`default`/primary, other=`muted`, align end/start). Presentational (cva + div; the radix variant's only primitive import is `Slot`). Visual parity near-exact (`rounded-2xl`→`rounded-xl` recorded; §7.2 screenshot obligation). The TODO names live chat explicitly. |
| A3 | `kbd` | **ADOPT** | `ShortcutsHelpDialog.tsx:49-54` hand-rolls styled `<kbd>` elements; the catalog component is the canonical replacement (pure — zero primitive imports). Covers the app-wide rows AND the page-scoped sections (the email S14 bindings ride `useShortcutsSections`). |
| A4 | `button-group` | REJECT | The two hand-rolled connected-button clusters: the calendar toggle goes to `toggle-group` (A-adjacent, §4 B11 — it needs selection semantics, not grouping); the compose-editor toolbar (25 controls, `EmailComposeEditor.tsx:280-300`) already carries `aria-pressed` + an approved connected look — wrapping it is churn without a gap. |
| A5 | `chart` | REJECT | No chart surface exists (`/erp` is a redirect interstitial; no dashboard). Adds `recharts@3.8.0` weight for zero consumers. Revisit if a dashboard is ever built. |
| A6 | `code-block` | REJECT | No code-display surface (the JSON viewers live in the Editable system — a rewrite target, not a viewer). |
| A7 | `combobox` | REJECT | No shipped page has a select-with-typeahead need today: global search is Dialog+Input+result list (its gap is keyboard access, §5 row 9), pickers use Radix `Select`/ApiList. The gallery's `TestCombobox` is a demo, not a need. Revisit if a picker need arises. |
| A8 | `direction` | REJECT | The app is LTR (en/pl); no RTL consumer. |
| A9 | `empty` | REJECT | Empty states are established and approved (chat empty thread = icon+text `ChatPage.tsx:112`; email "no emails configured" = `Workspace`; reading-pane error card). The dashed-border container differs from the app's white-card language — adoption is visual churn on proven surfaces. Revisit when a NEW empty-state surface is built. |
| A10 | `field` | REJECT | Forms (credentials, signin, settings) use the established Label+Input convention with working semantics; `field`'s description/error grouping has no broken surface to fix. A wholesale form-system adoption exceeds the bar. Recorded as a future option for new forms. |
| A11 | `input-group` | REJECT | `ApiListSearch`'s icon+input is a single addon; swapping the raw input for the app's `Input` + keeping the icon overlay is simpler and matches the established pattern (§5 row 7). The addon system has no second consumer. |
| A12 | `item` | REJECT | List rows (chat `ConversationList`, email sidebar/list, ApiListTable) are listbox/table-pattern rows carrying selection semantics the presentational `item` doesn't provide. |
| A13 | `marker` | REJECT | No annotation/marker surface in the ERP; docs list it aria-base-only. |
| A14 | `message` | REJECT | The message family (avatar/header/content/footer) would restructure the chat thread's layout — the thread intentionally shows sender-name text, no per-message avatar; `ConversationThread` (manual scroll + `RefetchButton`) is proven end-to-end (step 4 stage C). Restructure ≠ "where it makes sense". Recorded as a future option if chat gains avatars. |
| A15 | `message-scroller` | REJECT | Adds the `@shadcn/react` runtime dependency + scroll management duplicating the proven `ConversationThread`. |
| A16 | `native-select` | REJECT | The app's Radix `Select` is consistent and tested (settings, `ItemsPerPageSelect`, svg canvas-size). A native select regresses the visual language + mobile UX. |
| A17 | `questionnaire` | REJECT | `@shadcn/react` dep; no questionnaire surface. |
| A18 | `spinner` | REJECT | The app's convention is `IconLoader2 animate-spin` (e.g. `EmailCompose.tsx:715`) + `Skeleton` — no hand-rolled spinner mess to standardize. |
| A19 | `toast` | REJECT | sonner is established and battle-tested (`Toaster` in `routes/erp.tsx:6,106`; the S15 lost-toast fix; test conventions). The upstream `toast` is base/ui-sdk-only (Base UI) — swapping regresses a proven surface and splits the dialect. |
| A20 | `trace` | REJECT | No trace/observability surface in the ERP. |

**Counts: ADOPT 3 · REJECT 17.**

## 4. Adjudication B — catalog components present in `@bluevoid/ui` but missing from apps/web

These are "newer than the app" in the in-repo sense (the `/test` pages already demonstrate them). Verdicts:

| # | Component | Verdict | Rationale |
|---|---|---|---|
| B1 | `breadcrumb` | REJECT | No breadcrumb surface exists (legacy had none; detail pages carry no hand-rolled breadcrumbs). Adding a navigation layer is a feature, not a sweep. Recorded as future. |
| B2 | `calendar` (react-day-picker) | REJECT | The calendar page is a hand-rolled dayjs **order/event** calendar (events per day) — a different purpose from a date picker; `EditableDate` uses `react-calendar` (legacy Editable system, works, `EditableDate.tsx` import verified). Replacing either is a large rewrite with no functional gain. |
| B3 | `form` (react-hook-form) | REJECT | `react-hook-form` is not an apps/web dependency; the manual-state forms work. Wholesale adoption exceeds the bar. |
| B4 | `input-otp` | REJECT | No OTP surface. |
| B5 | `menubar` | REJECT | No app menubar (the nav rail is custom gradient chrome). |
| B6 | `multi-select` | REJECT | Intentionally not ported to apps/web (the legacy `MultiSelect.tsx` was dropped in the port); the live system is `EditableMultiSelect`. No shipped page needs a shadcn multi-select today. |
| B7 | `navigation-menu` | REJECT | Same as B5 — no consumer. |
| B8 | `pagination` (upstream variant) | REJECT | The app's legacy `Pagination` primitive is in use (`TasksPage`, gallery) and works; the upstream variant (button-dep, different look) is churn on a working control. |
| B9 | `sidebar` | REJECT | The app's navigation rail is established legacy gradient chrome (`components/layout/Navigation/`); `@bluevoid/ui`'s sidebar serves future sub-apps. Replacement is a massive visual change. |
| B10 | `sonner` (wrapper) | REJECT | The app mounts sonner's `Toaster` directly (fine); the wrapper exists in `@bluevoid/ui` for framework-agnostic theme passing. No need in apps/web. |
| B11 | `toggle-group` | **ADOPT** | The calendar month/week mode toggle (`calendar.tsx:73-93`) is a hand-rolled segmented control with **no `aria-pressed`/accessible names** (icon-only buttons) and an off-token `bg-sky-700/25` active state. Radix `ToggleGroup` gives proper radio-group semantics (`aria-checked`) + token styling. Needs: new dep `@radix-ui/react-toggle-group` (exact-pin `1.2.6` — the version `packages/ui`'s range resolves to in the lockfile, keeping one copy) + `ToggleGroup.tsx` (radix-vega; adaptation §6.3) + two i18n keys (§7.5). |
| B12 | `use-color-scheme` | REJECT | The app's theming is the dark-class model (`styles.css`); the `data-color-scheme` variant hook powers `@bluevoid/ui`'s theme.css scheme variants — no apps/web consumer. |

**Counts: ADOPT 1 · REJECT 11.**

## 5. Adjudication C — page-level findings, residuals, and settled surfaces

| # | Finding | Verdict | Rationale / resolution |
|---|---|---|---|
| C1 | **`Button` `asChild` is latent-broken** (S15 residual). `apps/web/src/components/ui/Button.tsx:58-68`: under `asChild`, `Slot` receives `[false, child, false]` from the unconditional section guards (`:65-67`) and `React.Children.only` throws, crashing via the error boundary. S15 avoided it locally (plain `<a>` + `buttonVariants`). **Fix sketch (S15 report §5, the starting point): when `asChild`, pass `children` straight to `Slot`; render the section guards only on the `button` path.** Plus: add `icon-xs`/`icon-sm`/`icon-lg` sizes (additive — upstream vega dimensions `size-6/8/10`, Tailwind 4 `size-*`) so registry components (`AttachmentAction` defaults to `icon-xs`) compose. New test pins the fix (Slot passes a single child through; section guards still render on the button path). | **ADOPT** | Batch B1. Every future `asChild` user (registry components included) depends on this. |
| C2 | Chat `MessageItem` hand-rolled bubbles | **ADOPT** | Via A2 `bubble`. Batch B2. |
| C3 | Email compose attachment chips hand-rolled | **ADOPT** | Via A1 `attachment` (size `xs`/`sm`, `state="done"`, media icon variant, remove `AttachmentAction`). The global "Uploading…" line (`EmailCompose.tsx:713-717`) stays — per-file uploading states are a behavior change beyond the sweep's bar (recorded as a future option). Batch B3. |
| C4 | Email reading-pane attachment cards hand-rolled | **ADOPT** | Via A1 `attachment` (media icon variant; whole-card download preserved via `AttachmentTrigger asChild` wrapping the existing `<a href={attachmentHref(file)}>`). Image **preview thumbnails** stay out (the current cards are icon-based; a sharp-preview endpoint is a feature, not a swap — recorded). Batch B3. |
| C5 | Cheat-sheet hand-rolled `<kbd>` | **ADOPT** | Via A3 `kbd`. Batch B4. |
| C6 | Calendar mode toggle: a11y gap + off-token | **ADOPT** | Via B11 `toggle-group` + `month_view`/`week_view` i18n keys (en+pl) as accessible names. Batch B5. |
| C7 | `ApiListSearch` raw input (off-token `focus:border-sky-600`, `text-gray-500`) | **ADOPT** | Swap to the app's `Input` primitive (keep the icon overlay + `pr-8` padding). One file fixes 7 list pages + warehouse (verified consumers). Batch B4. |
| C8 | `TasksPage` search input (raw, legacy `rounded-full`/`gray-400`/`sky-600`) | **ADOPT** | Swap to `Input`. Batch B4. |
| C9 | Global-`Search` result rows: clickable `<div>`s, no keyboard access (`Search.tsx:99-125`) | **ADOPT** | Convert rows to keyboard-accessible buttons using the existing `Button` (ghost, `justify-start`, full-width) inside a list container; no new strings (reuse `t.order.plural`/`t.customer.plural`); hover affordance added (recorded; screenshot obligation §7.6). Batch B4. |
| C10 | Dead email components: `EmailList.tsx`, `EmailFolderTree.tsx`, `EmailViewApi.tsx` | **ADOPT** (removal) | Comment-only references verified (§2.3); the S12 follow-up is due (S13–S15 confirmed). They carry legacy off-token styling (e.g. `EmailList.tsx:85` raw rounded-full input) — removal shrinks the dialect surface. `EmailView.tsx` STAYS (live: `OrderMessagesView.tsx:18`). Batch B5. |
| C11 | Gallery (`/erp/settings/shadcn`, 37 demos) would go stale | **ADOPT** (extension) | Add `TestBubble`, `TestAttachment`, `TestKbd`, `TestToggleGroup` demos + wire into `ShadcnPage` (step-3 "one demo per component" pattern). Batch B5. |
| C12 | Email GUI's app-local component source | **KEEP** | Its plan's decision (`step6-email-modernization-plan.md` §4.3 — built the three-pane GUI from app-local primitives; the sweep was anticipated to "find them where it finds everything else"). No strong justification to revisit: the GUI is freshly built, screenshot-approved, and fully app-local. The sweep adopts NEW app-local components into it (C3/C4) — consistent with, not a revision of, that decision. |
| C13 | Email GUI tints (`bg-black/5`, `bg-white/10`, `text-gray-400` in `EmailSidebar.tsx:147-148`, `EmailComposeEditor.tsx:292,322`, `EmailView.tsx:58`) | **KEEP** (recorded observation) | Dark-mode-safe overlay tints on freshly built, approved surfaces; a token restyle is visual churn with no functional gain. Recorded as a future polish candidate — NOT a sweep change. |
| C14 | `EmailCredentialsPage` raw `<table>` | **REJECT** | Fresh S15 surface, approved shots, simple 5-column table works; the Table-primitive swap is churn (§2.4). Recorded. |
| C15 | SVG editor (all surfaces) | **KEEP** | Operator-settled twice (app-local primitives; hard-coded English — `svg-editor-plan.md` §0, §10). Not re-opened. Its primitives (Button/Input/Label/Select/Slider/Popover/Tooltip/Separator) stay as-is. |
| C16 | Listbox rows (chat `ConversationList`, email sidebar/list pane) | **KEEP** | Raw `<button>` rows are the intentional listbox pattern (roving focus, `aria-selected`) — established in steps 4/6.4 and a11y-complete. |
| C17 | App chrome (Header, Navigation rail, MultiTabs, Workspace, Notifications, Search trigger) | **KEEP** | Faithful legacy ports; the `Navigation.tsx:153` hydration mismatch is a pre-existing recorded follow-up (S12), out of sweep scope. |
| C18 | Editable system (20 files), Spreadsheet, Scanner, Flags | **KEEP** | Deeply integrated legacy systems (DisplayCell inline-editing, react-spreadsheet grids, webcam/quagga scanning) — rewrites exceed the bar; all function and are proven. |
| C19 | Auth pages, settings pages (index/colors/editable/tests), landing stub, `/test` pages | **KEEP** | Established surfaces. The landing stub's template content ("Project ready!") is recorded as an observation for the operator — a content/rebrand decision, not a component-sweep change. |
| C20 | `TasksPage` sort-button legacy className (`:121`) | **REJECT** | It IS the Button primitive with a legacy className — restyling an established page's button is churn; the raw-input swap (C8) is the real gap. Recorded. |
| C21 | `EmailSendModal` (dead, imported by `/erp/email`) | **KEEP** | The route's docblock records the deliberate fidelity decision ("the port keeps the dead modal"); removing it changes a recorded port decision. Out of sweep scope. |

**Counts: ADOPT 11 · KEEP 8 · REJECT 2.** (The five component-application rows C2–C6 are the page-level side of A1–A3/B11 — counted once here as page findings; the component verdicts live in §3/§4. No double-counting across tables: 20 + 12 + 21 = 53 rows, ADOPT 3+1+11 = 15, KEEP 8, REJECT 17+11+2 = 30.)

## 6. Reconciliation recommendation (the dialect question)

The standing architecture decision (Steps 1–4, recorded in the email plan §4.3): apps/web imports app-local primitives and does NOT import `@bluevoid/ui`; the sweep "reconciles dialects later." The three options, adjudicated:

| Option | Trade-offs | Verdict |
|---|---|---|
| **A — Unify on app-local shadcn; keep `@bluevoid/ui` as-is** | The shipped app stays one dialect (Radix, exact pins, `@/utils/cn`, `styles.css` tokens). `@bluevoid/ui` keeps its purpose (future sub-apps) + 316 tests + 51 `/test` pages untouched. Drift between the two sets is acceptable and recorded — the catalog already diverges by design (it demos breadcrumb/calendar/form/etc. the app doesn't use). Cost: the two sets evolve independently; the vite `dedupe` list must stay honest if `/test` ever meets a new primitive. | **ADOPTED** |
| B — Migrate apps/web to `@bluevoid/ui` | Every page import rewritten (76 Button sites + 119 page-components); the Button API differs (no `leftSection`/`rightSection` — the legacy extension the ported pages use); theme entry swaps (`theme.css` vs `styles.css` token sets differ); Radix `^1.1.x` ranges vs the app's exact pins re-open the drift class the `vite.config.ts:11-24` dedupe was built to contain. Zero functional gain — the catalog's components are a SUBSET of what the app already has, minus the app's customs. | REJECTED |
| C — Per-component choices (two dialects shipped) | Puts Base UI-based and Radix-based primitives in one app — exactly the split this sweep exists to resolve; doubles the a11y/theming surface. | REJECTED |

**Recommendation (recorded): Option A.** The operator's binding direction is "adopt newer shadcn components" — the components come from the registry; the reconciliation question is WHERE they live. They live in `apps/web/src/components/ui` (the shipped dialect). `@bluevoid/ui` is kept as-is; mirroring the new components into it is **deferred until a sub-app consumes it** (recorded seam — mirroring now doubles the diff with no page benefit; the catalog is explicitly a reference, not a shipped surface).

### 6.2 Variant policy: `radix-vega`, fetched manually

The registry serves both families (§1.4). The app's dialect is Radix → Stage B fetches **`radix-vega`** variants. The CLI (`npx shadcn add`) is NOT used, for two recorded reasons: (1) `components.json` style `base-vega` would pull Base UI-based components (a second primitive family in one app — Option C's failure mode); (2) the CLI resolves each component's `registryDependencies` — e.g. `attachment` depends on `button`, and the CLI would overwrite the legacy `Button.tsx` with the base-vega Base UI rewrite (a regression across 76 call sites). Manual per-item fetch is deterministic: `https://ui.shadcn.com/r/styles/radix-vega/<name>.json` (fetched + inspected 2026-12-25 for every component this plan adopts).

### 6.3 Adaptation rules (applied to every adopted component, recorded once)

1. `import { cn } from "cn"` → `import { cn } from "@/utils/cn"` (the app's single util — clsx+tailwind-merge; avoids two `cn` implementations shipping together).
2. `import { Slot } from "radix-ui"` (umbrella) → `import { Slot } from "@radix-ui/react-slot"` (the app pins individual packages; no umbrella dep exists). Same for `ToggleGroup` → `@radix-ui/react-toggle-group`.
3. `import … from "@/registry/radix-vega/ui/<name>"` → `@/components/ui/<Name>` (the app's PascalCase files; note the app's `Button` is a DEFAULT export — `import Button from "@/components/ui/Button"`).
4. `toggleVariants` comes from the app's existing `Toggle.tsx:45` export (verified) — no new toggle file.
5. New dependency: `@radix-ui/react-toggle-group` exact-pinned `1.2.6` (the version the lockfile already resolves for `packages/ui`'s `^1.1.11` — one copy in the tree; apps/web's convention is exact pins).
6. Keep the upstream `data-slot` attributes + class structure verbatim (they are the component's contract); only the imports change.
7. If the registry changes before Stage B runs: re-fetch the same URLs, re-apply rules 1–6, and record any diff in the batch commit (the fetched contents are the contract; §7 batch verification catches drift via the battery + dev-run).

### 6.4 What is NOT mirrored

`@bluevoid/ui` and `packages/test-pages` receive no changes (no new components, no test pages for them). Rationale: Option A keeps the catalog a stable reference; the `/test` surface demos the catalog dialect, not the app's set (it already demonstrates components the app lacks — recorded in §1.2). The gallery that matters for the app is `/erp/settings/shadcn` (C11).

## 7. Stage B — the adoption plan (batches, verification, screenshots)

Each batch lands **battery-green** (root `pnpm typecheck && pnpm lint && pnpm test && pnpm build`, Node 22 via nvm, `packages/db` rebuilt first — the stale-dist landmine) and is committed + pushed to `new_2026`. Commit convention: `feat(web)`/`fix(web)`/`chore(web)` + `docs`. The TODO 6.5 box is checked ONLY in the final closeout (after B5 + verification), never before.

### 7.1 Batch B1 — component foundation (no page changes)

- **Button hardening (C1):** `asChild` fix per the S15 sketch (children straight to `Slot` on the asChild path; section guards only on the button path) + additive `icon-xs`/`icon-sm`/`icon-lg` sizes; new test `Button.test.tsx` pins: asChild passes the single child through (no `Children.only` throw), left/right sections still render on the button path, `buttonVariants` unchanged for existing sizes.
- **New primitives (adapted per §6.3):** `Kbd.tsx` (A3), `Bubble.tsx` (A2), `Attachment.tsx` (A1), `ToggleGroup.tsx` (B11) — verbatim upstream structure, imports adapted, `data-slot` attrs kept.
- **Dependency:** `+ @radix-ui/react-toggle-group@1.2.6` (exact pin; `pnpm --filter @bluevoid/web add`).
- **Verification:** battery; `Button` test green; typecheck proves the adaptations compile. **No screenshots** (no visual change yet). Commits: `fix(web): Button asChild + additive icon sizes` then `feat(web): adopt shadcn primitives — Kbd, Bubble, Attachment, ToggleGroup (registry radix-vega)`.

### 7.2 Batch B2 — chat bubbles (C2)

- `MessageItem.tsx` → `Bubble`/`BubbleContent` (own: `variant="default" align="end"`; other: `variant="muted" align="start"`); sender-name + timestamp rows stay inside `BubbleContent`; pending opacity stays. `ConversationThread`/`ConversationList`/composer untouched.
- **Verification:** battery; dev-run of `/erp/chat` (seeded conversations, DEMO sign-in per step 6.2 precedent) — light + a pending-state check.
- **Screenshots (INSTRUCTIONS.md naming, never overwrite):** `step6-shadcn-sweep-chat-final.png` (thread, bubbles). Recorded visual delta: `rounded-2xl`→`rounded-xl`, identical tokens.

### 7.3 Batch B3 — email attachment UI (C3, C4)

- `EmailCompose.tsx` chips → `Attachment` (size `xs`/`sm`, `state="done"`, `AttachmentMedia` icon variant by mimetype, `AttachmentContent` title=name + description=size, `AttachmentActions` → remove `AttachmentAction`); the `sr-only` file input + global "Uploading…" line stay. `EmailReadingPane.tsx` cards → `Attachment` (`state="done"`, icon media, title/description) with the whole-card download preserved via `AttachmentTrigger asChild` wrapping the existing `<a>`; `AttachmentAction` (download) optional — the card-level anchor is the primary affordance (recorded decision: keep the anchor, skip the extra action button to avoid a nested-interactive element).
- i18n: no new keys (existing `emailClient` aria-labels reused).
- **Verification:** battery; dev-run of the email GUI against the seeded DB (the DB-backed list renders seeded mail without an IMAP server — plan §6.2; the S15 phase harness is the precedent for the auth/session method); compose-with-attachment + reading-pane-with-attachment flows checked.
- **Screenshots:** `step6-shadcn-sweep-email-compose-attachments-final.png`, `step6-shadcn-sweep-email-reading-attachments-final.png`.

### 7.4 Batch B4 — search surfaces + cheat-sheet (C5, C7, C8, C9)

- `ApiListSearch.tsx` raw input → `Input` (icon overlay + padding kept); `TasksPage.tsx` search input → `Input`; `Search.tsx` result rows → keyboard-accessible `Button` (ghost, `justify-start`, full-width) rows (C9 — no new strings); `ShortcutsHelpDialog.tsx` hand-rolled `<kbd>` → `Kbd`/`KbdGroup`.
- **Verification:** battery; dev-run: one ApiList page (order or customer list — search focus + token check), tasks page search, Ctrl+K panel (keyboard navigation of result rows), `?` cheat-sheet (kbd rendering, light + the email-scoped section).
- **Screenshots:** `step6-shadcn-sweep-order-list-search-final.png`, `step6-shadcn-sweep-search-panel-final.png`, `step6-shadcn-sweep-shortcuts-dialog-final.png`. Recorded deltas: ApiListSearch/TasksPage inputs adopt token styling (no more sky-600/gray-400); search rows gain a hover affordance; kbd chips adopt the upstream Kbd look (h-5, font-sans — recorded).

### 7.5 Batch B5 — calendar toggle + gallery + hygiene (C6, C10, C11)

- `calendar.tsx` month/week toggle → `ToggleGroup type="single"` + two `ToggleGroupItem`s (icons kept; `value="month"|"week"`; `aria-label` from new i18n keys). **i18n:** add `month_view`/`week_view` to `packages/i18n/src/locales/{en,pl}.json` (en: "Month view"/"Week view"; pl: "Widok miesiąca"/"Widok tygodnia") — flat keys per the file's convention; the parity test (`i18n.test.ts`) enforces en/pl structural identity; both languages ship in the same commit as the UI.
- **Hygiene (C10):** delete `EmailList.tsx`, `EmailFolderTree.tsx`, `EmailViewApi.tsx` (comment-only references verified §2.3; S12 follow-up due). `EmailView.tsx` + `EmailSendModal` stay (C21).
- **Gallery (C11):** `TestBubble.tsx`, `TestAttachment.tsx`, `TestKbd.tsx`, `TestToggleGroup.tsx` demos + `ShadcnPage` wiring (step-3 pattern).
- **Verification:** battery (incl. the i18n parity test); dev-run: calendar month/week toggle (keyboard: arrow-key/radio semantics + accessible names), gallery page (4 new demos render), email inbox still renders after the deletions (the dead files' routes are unaffected — comment-only refs).
- **Screenshots:** `step6-shadcn-sweep-calendar-toggle-final.png`, `step6-shadcn-sweep-settings-gallery-final.png`. Recorded deltas: toggle active state `bg-sky-700/25` → token `data-[state=on]:bg-muted`; the two icon buttons gain accessible names.

### 7.6 Screenshot obligation summary (Stage B)

Seven new shots, all `step6-shadcn-sweep-*` (no collisions with existing names — verified against `ERP_ARTIFACTS/`): chat, email compose attachments, email reading attachments, order-list search, search panel, shortcuts dialog, calendar toggle, settings gallery (eight incl. the gallery). Method per `/home/tyfon/ERP_ARTIFACTS/INSTRUCTIONS.md`: Playwright/CDP headless, 1440×900, dev server, seeded DB + DEMO sign-in, wait for real content; the stage report lists every file with page + tag. No existing shot is overwritten.

### 7.7 Closeout (after B5)

Final battery + the eight screenshots; check TODO 6.5 with the evidence; write the stage report (`/home/tyfon/ERP_ARTIFACTS/step6-shadcn-sweep-b-report.md`). The operator's TODO wording ("adopt newer shadcn components where they make sense") is satisfied by: 4 new components + 1 component fix + 4 primitive/a11y swaps + gallery/hygiene, with all 28 rejected candidates recorded with rationale (§3/§4/§5).

## 8. Risks and defaults — recorded

| # | Risk | Default decision |
|---|---|---|
| 1 | Registry drift before Stage B runs (the catalog moves) | §6.3 rule 7: re-fetch the recorded URLs, re-apply the adaptation rules, record the diff in the batch commit. The battery + dev-run catch any breakage. |
| 2 | `Bubble` visual delta (rounded-2xl→xl, padding) | Recorded; the screenshot obligation (§7.2) proves parity. Tokens are identical (primary/muted). |
| 3 | `ToggleGroup` active-state visual change (sky→muted) | An improvement (token styling) — recorded + screenshot. The a11y gain (radio semantics + names) is the point. |
| 4 | Search-row hover affordance (new state) | Recorded; keyboard access is the point; the hover state matches the app's button language. |
| 5 | Email shots need seeded data / no IMAP server | The DB-backed list renders seeded mail without a server (email plan §6.2); the S15 phase harness is the session/auth precedent. No live IMAP/Google (the ban holds). |
| 6 | `@radix-ui/react-toggle-group@1.2.6` vs the app's `react-toggle@1.1.0` | Separate packages; the lockfile already resolves 1.2.6 for `packages/ui` — one copy in the tree. Exact pin per app convention. |
| 7 | The vite `dedupe` list if a new primitive meets Radix drift | Only `toggle-group` is new; it is an apps/web-only import (no `@bluevoid/ui` chain) — the dedupe list is unaffected. If Stage B ever touches `@bluevoid/ui`, re-check the list (recorded in §6 Option A). |
| 8 | Deleting the dead email files breaks something | References are comment-only (verified §2.3); the build tree-shakes them today, so deletion is behavior-neutral; the battery + email dev-run (B5) prove it. |
| 9 | Scope creep into the rejected candidates | §3/§4/§5 are the contract — a rejected component is NOT adopted "while we're in there." The operator's bar is the limit. |
| 10 | i18n parity | Only `month_view`/`week_view` added (B5); the parity test enforces en/pl; both languages ship in the same commit. No other batch introduces strings. The SVG editor's English exemption is untouched (C15). |

## 9. Verification of this planning stage

- **Docs-only change:** no component, page, or config file is touched by this stage (the plan + report only). TODO.md 6.5 stays unchecked; no other box touched.
- **Battery (the stage's proof), run at this HEAD with Node 22.24.0 (nvm) + pnpm 12.30.1, `packages/db` rebuilt first (stale-dist landmine):** root `pnpm typecheck && pnpm lint && pnpm test && pnpm build` → **exit 0; typecheck clean; lint = baseline warnings, 0 errors; build succeeded; tests 1434 pass + 173 skip, 0 failures** (the convention count — run WITHOUT `DATABASE_URL`, so the 159 DB-dependent email tests skip; per-package: i18n 24 · chat 51 (+14 skip) · svg-editor 420 · db 40 · email-message 108 (+96 skip) · email 152 (+63 skip) · ui 316 · test-pages 53 · web 270; total 1607 — matches the S15 convention count 1434+173; the kickoff's "1430" is recorded as superseded by this run's actual 1434). Log: `/tmp/opencode/step6-sweep-battery.log`.
- **Coverage:** every one of the 41 route files is surveyed (§2 — no page skipped); every catalog/new component candidate is adjudicated (§3: 20, §4: 12); every component-dialect residual from the S12–S15 reports is carried (Button asChild — C1; dead components — C10; the Navigation hydration mismatch + folderCounts scoping are recorded as pre-existing non-sweep follow-ups — C17/§2.1; the S13 two-copies-of-primitive bundling note is §1.2 context; the S14 undo-trash toast is a feature residual, not a component issue).
- **Evidence:** registry facts fetched + recorded 2026-12-25 (§1.4); repo facts cited file:line throughout; the sibling report `/home/tyfon/ERP_ARTIFACTS/step6-shadcn-sweep-a-report.md` carries the dialect inventory + fetch log.