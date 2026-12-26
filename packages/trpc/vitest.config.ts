import { defineConfig } from "vitest/config"

// PC35: minimal vitest config matching the repo's package convention
// (packages/svg-editor/vitest.config.ts). NODE environment — the trpc
// package's procedure factories are pure query-builders (no DOM). The src-only
// include keeps vitest's default `**/*.test.ts` from picking up test-ish files
// outside the source. Oracle property files (*.oracle.property.test.ts) run in
// this normal suite, the same pattern PC34 recorded for the svg-editor
// round-trip oracle. PC35 scoped the simpleSearch column-guard oracle (§9.4 of
// docs/oracles-summary.md) and DEFERRED it on inspection — the law, the
// reasoning, and the recorded decision live there. This config + the package's
// two oracle devDeps are the prepared seam: the suite reports no tests (the
// test script carries --passWithNoTests) until that oracle lands.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
