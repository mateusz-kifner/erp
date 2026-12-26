import { configDefaults, defineConfig } from "vitest/config"

// PC35: minimal vitest config matching the repo's package convention
// (packages/svg-editor/vitest.config.ts). The chat core is DOM-free by
// construction — limiter / queue / registry are pure logic, the router tests
// run in-process — so the environment stays NODE. The src-only include keeps
// vitest's default `**/*.test.ts` from picking up test-ish files outside the
// source (dist/, config files); packages/svg-editor's rationale verbatim.
// PC37 (operator decision 2026-12-26, docs/oracles-summary.md §14 — the
// "alternative" to §12 item 4): the oracle property files LEAVE this normal
// suite — they ran inline here under the PC34 pattern until PC36's close.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    // PC37: gate the oracle property files out of the normal run — the same
    // mechanism packages/svg-editor/vitest.config.ts records (pattern gate,
    // defaults spread in, dedicated `pnpm test:oracles` invocation via the
    // sibling vitest.oracle.config.ts). Typecheck coverage is unchanged: the
    // root tsconfig's **/*.ts include still covers the oracle files.
    exclude: [...configDefaults.exclude, "**/*.oracle.property.test.ts"],
  },
})
