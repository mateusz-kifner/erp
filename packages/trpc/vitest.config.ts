import { defineConfig } from "vitest/config"

// PC35: minimal vitest config matching the repo's package convention
// (packages/svg-editor/vitest.config.ts). NODE environment — the trpc
// package's procedure factories are pure query-builders (no DOM). The src-only
// include keeps vitest's default `**/*.test.ts` from picking up test-ish files
// outside the source. PC35 scoped the simpleSearch column-guard oracle (§9.4 of
// docs/oracles-summary.md) and DEFERRED it on inspection — the law, the
// reasoning, and the recorded decision live there. This config + the package's
// two oracle devDeps are the prepared seam: the suite reports no tests (the
// test script carries --passWithNoTests) until that oracle lands. PC37
// (operator decision 2026-12-26, docs/oracles-summary.md §14) gated oracle
// property files OUT of the normal vitest run in packages/svg-editor +
// features/chat — exclude in the normal config + a dedicated `test:oracles`
// invocation (vitest.oracle.config.ts). No oracle file exists here yet, so
// this config stays untouched; when the deferred oracle lands it follows that
// gated pattern (the same exclude + oracle config + script), NOT this include.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
