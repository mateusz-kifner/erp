import { fileURLToPath } from "node:url"

import { configDefaults, defineConfig } from "vitest/config"

// PC33: the editor's UI layer (src/ui) moved here from apps/web's
// page-components/erp/svg-editor. Those components still consume the app's
// shared primitives (`@/components/ui/*`, `@/utils/cn`,
// `@/types/TablerIconType`) — app-wide shadcn-style components used by 70+
// other files, which this package must NOT depend on (apps/web depends on
// this package; the dependency must not reverse, and the plan doc records
// the deliberate component-dialect split from @bluevoid/ui). Until the
// planned app-local-vs-library consolidation (TODO 6.5 sweep) the package's
// OWN tooling bridges `@/` to the app's source: this alias for vitest, the
// paths mapping in tsconfig.json for tsc. Inside apps/web nothing changes —
// its own tsconfig/vite already resolve `@/` natively.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@\//,
        replacement: fileURLToPath(
          new URL("../../apps/web/src/", import.meta.url)
        ),
      },
    ],
  },
  test: {
    // Default stays NODE — the core tests' baseline environment (the core
    // is DOM-free by construction). The moved UI tests (src/ui) opt into
    // jsdom per file with the `@vitest-environment` docblock; they ran
    // under jsdom in apps/web before PC33. A GLOBAL jsdom here would break
    // the core's round-trip fixture loader: under jsdom,
    // `new URL(x, import.meta.url)` resolves to an http URL — the landmine
    // renderer.test.ts records (S6 report).
    environment: "node",
    setupFiles: ["./src/test-setup.ts"],
    // Only src — the packages/ui and apps/web rationale verbatim: vitest's
    // default include would otherwise pick up test-ish files outside the
    // source (dist/, config files).
    include: ["src/**/*.test.{ts,tsx}"],
    // PC37 (operator decision 2026-12-26, docs/oracles-summary.md §14 — the
    // "alternative" to §12 item 4): the oracle property files LEAVE the
    // normal run. Gating by pattern (not by narrowing the include above,
    // which stays the single record of what the normal suite IS); vitest's
    // default excludes are spread in so a future include-widening keeps
    // them. The oracle-only invocation is `pnpm test:oracles` (the sibling
    // vitest.oracle.config.ts). Typecheck coverage is unchanged: the root
    // tsconfig's **/*.ts include still covers the oracle files.
    exclude: [...configDefaults.exclude, "**/*.oracle.property.test.ts"],
  },
})