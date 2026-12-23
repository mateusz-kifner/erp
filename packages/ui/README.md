# @bluevoid/ui

Shared UI components (shadcn-based), reused by future sub-apps — TODO target
layout, step 3.

- **Base set**: ported from `charger-configurator` (`src/components/ui/*`), the
  TODO-named reference — shadcn **new-york** style, **Tailwind 4 CSS
  variables**, dependency versions per the reference's `package.json`.
- **Customs named by the TODO**: ColorPicker, MultiSelect, DisplayCell,
  Pagination — ported faithfully from the legacy apps (see below).
- **Theming**: `import "@bluevoid/ui/theme.css"` after `tailwindcss` in the
  consuming app's stylesheet. The package ships the reference's variable set
  (default scheme + eight `data-color-scheme` variants, light + dark, semantic
  `@theme inline` mapping). Components use semantic tokens
  (`bg-primary`, `text-muted-foreground`, …) so a consuming app can theme them
  with its own variables instead (apps/web does).

## Usage

```tsx
import { Button, InputColor, DisplayCell } from "@bluevoid/ui"
```

Source-consumed like the other workspace packages (`exports` → `src/index.ts`);
React 19+ is a peer dependency. Tailwind 4 is required (the components use
TW4-era shadcn classes).

## Inventory & provenance

### shadcn base set — ported from charger-configurator (46 files)

accordion, alert, alert-dialog, aspect-ratio, avatar, badge, breadcrumb,
button, calendar, card, carousel, checkbox, collapsible, command, context-menu,
dialog, drawer, dropdown-menu, form, hover-card, input, input-otp, label,
menubar, navigation-menu, pagination, popover, progress, radio-group,
resizable, scroll-area, select, separator, sheet, sidebar, skeleton, slider,
sonner, switch, table, tabs, textarea, toggle, toggle-group, tooltip,
use-color-scheme.

Adaptations (all recorded):

- Alias imports rewritten to package-relative (`@/lib/utils` → `../../lib/utils`).
- **Icons: `@tabler/icons-react`, not lucide.** The TODO's "lucide icons" comes
  from the reference's `components.json` metadata, but the reference's actual
  components import tabler icons exclusively (only its excluded icon-picker
  data script reads lucide's icon list). apps/web's step-1.2 preset is tabler
  too. Tabler keeps the package consistent with both the reference's code and
  the ERP's established icon language; `components.json` here records
  `"iconLibrary": "tabler"`.
- `sonner.tsx`: the reference couples its Toaster to `next-themes`
  (`useTheme`). This package is framework-agnostic — the coupling is dropped;
  pass `theme` through props instead.
- `form.tsx`: the reference wires `FormLabel` to its ERP-custom
  `label.old.tsx` (which renders `null` without a `label` prop — incompatible
  with standard `<FormLabel>Email</FormLabel>` usage). The package's Form
  uses the standard `label.tsx` instead.
- `use-color-scheme.tsx` (reference: `useColorScheme.tsx`): kept — it is
  framework-agnostic (mantine `useLocalStorage` + a `data-color-scheme`
  attribute) and powers the theme.css scheme variants.

Deliberately **not** ported from the reference:

- `icon-picker.tsx` / `icon-picker-action.ts` / `icon-picker-data.ts` —
  charger-configurator app-specific (their charger icon library: `IconDyn`,
  `icons/local` data, a `node:fs` build-time generator). Not a shadcn base
  component; no ERP consumer.
- `theme.tsx` — theme-switcher chrome coupled to `next-themes`
  (`ThemeProvider`/`ThemeToggle`); app-level, not the base set. Sub-apps can
  build their own switch on `useColorScheme` + the theme.css variants.
- `label.old.tsx` — the ERP-custom Label (copy-to-clipboard button, required
  star, help tooltip, hardcoded Polish toast). It stays app-local: apps/web
  already carries it as `src/components/ui/Label.tsx` and ~all page-components
  consume it there.

### Custom components — ported from the legacy apps (TODO-named)

| Component | Source | Notes |
|---|---|---|
| `Pagination` (+ compound parts, `usePaginationState`) | charger-configurator `pagination.tsx` | The TODO's "Pagination": mantine `usePagination`-backed, tabler icons — the reference's own custom control, not the vanilla shadcn one. Ported verbatim. |
| `InputColor` (+ `ColorArea`, `ColorSwatches`, `HueSlider`, `AlphaSlider`, `useColor`, `colors.json`) — the ColorPicker | apps/web `src/components/ui/ColorPicker/` (legacy port) | Files normalized to kebab-case; `Button` imports switched to the package's named export (apps/web's legacy Button is a default export with a different API — the used props are compatible). Depends on `@bluevoid/i18n` (`t.color_palette`) — ERP sub-apps all carry `TranslationsProvider`; smoke tests wrap it. |
| `DisplayCell`, `DisplayCellExpanding` | apps/web `src/components/ui/` (legacy ports) | Verbatim (legacy stone/gray colors kept — faithful). |
| `SimpleTooltip` | apps/web `src/components/ui/` (legacy port) | Verbatim. Its `.tooltip*` CSS rules come from the legacy `globals.css` and are shipped in `theme.css` (apps/web never carried them — a cosmetic gap there; the package version behaves as designed). Known legacy quirk kept: the position/delay class concatenation (`…text-stone-200${position}-${align}`) doesn't produce the CSS's position classes — fixing it is left to a stage with visual verification. |
| `MultiSelect` | legacy `src/components/ui/MultiSelect.tsx` | The legacy file shipped a no-op default export with the real "FancyMultiSelect" shadcn example **commented out** (charger-configurator stubs it the same way). This is the working port of that example, renamed to the TODO's name; the sample's hardcoded FRAMEWORKS options are kept verbatim. Generalising the API is left to a stage with a real consumer. |

Support: `lib/utils.ts` (`cn`), `hooks/use-mobile.ts` (sidebar),
`utils/equalHSV.ts` (ColorPicker), both from the respective sources.

### Stays app-local (apps/web) — placement decisions

These exist in apps/web but are **not** part of the shared base; they belong
to the legacy-port family the wiring stage migrates component-by-component:

- The legacy-flavoured shadcn ports in `apps/web/src/components/ui/`
  (PascalCase `Button.tsx` with `leftSection`/`rightSection` + `xs` size,
  `Pagination.tsx`, `DisplayCell.tsx`, …). They carry behavior legacy pages
  depend on; the TODO's rule is "overwrite only if functionality is
  preserved". Migration to this package is the wiring stage's job, per
  component.
- The ERP-custom `Label.tsx` (see `label.old.tsx` above).
- `RefetchButton.tsx`, `Wrapper.tsx` — small app-level helpers consumed by
  page-components; not TODO-named; wiring-stage candidates.
- `ApiList/`, `editable/`, `Flags/`, `Spreadsheet/`, `layout/` — page-level
  composites, not a shared component base.

## Tests

`pnpm --filter @bluevoid/ui test` — vitest 5 + jsdom, bare vitest matchers
(no jest-dom). The suite (54 files / 316 tests) has two layers:

- **Smoke** (`src/smoke.test.tsx`): the export surface resolves, representative
  base components render, and the TODO-named customs render with their real
  dependencies.
- **Per-component behavior tests** (`src/components/ui/*.test.{ts,tsx}`):
  user-observable outcomes for every shipped component — the customs
  (ColorPicker family, MultiSelect, DisplayCell ×2, SimpleTooltip,
  Pagination) and the shadcn base set (dialogs/overlays, form controls,
  disclosure/selection composites, menus, sidebar, carousel, drawer, OTP,
  resizable, scroll-area, presentational slots, …). Radix/vaul protocols are
  asserted as probed empirically against the installed versions; seven known
  quirks are asserted as-is (fix decisions deferred — see the step-3 stage
  reports in `/home/tyfon/ERP_ARTIFACTS`). Conventions: `settle()` helpers
  for macrotask-scheduled state (dismissable layers, hover cards, vaul,
  input-otp), `window.Image` stub for Avatar, capturing ResizeObserver stub
  for ScrollArea's overflow measurement, fake timers only where explicitly
  controlled. `vitest.config.ts` restricts includes to `src` so `dist/` never
  double-counts, and `tsconfig.build.json` excludes tests from the build.