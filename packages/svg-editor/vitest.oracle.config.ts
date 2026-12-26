import { defineConfig } from "vitest/config"

// PC37: the dedicated oracle-only invocation — `pnpm test:oracles` runs THIS
// config; the normal run (vitest.config.ts) excludes the oracle files.
// Deliberately standalone rather than merged from vitest.config.ts:
// mergeConfig concatenates include/exclude arrays, so a merge could not
// REMOVE the normal config's oracle exclude — the two configs must stay
// disjoint by construction. Minimal by design: the oracle files are core
// (node environment, relative imports only, jsdom pulled in via createRequire
// where a DOM is needed) — no alias, no setupFiles. Typecheck coverage lives
// in the root tsconfig (**/*.ts), not here.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.oracle.property.test.ts"],
  },
})