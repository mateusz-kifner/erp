import { defineConfig } from "vitest/config"

// PC35: minimal vitest config matching the repo's package convention
// (packages/svg-editor/vitest.config.ts). The chat core is DOM-free by
// construction — limiter / queue / registry are pure logic, the router tests
// run in-process — so the environment stays NODE. The src-only include keeps
// vitest's default `**/*.test.ts` from picking up test-ish files outside the
// source (dist/, config files); packages/svg-editor's rationale verbatim.
// The oracle property files (*.oracle.property.test.ts) run in this normal
// suite, the same pattern PC34 recorded for the svg-editor round-trip oracle.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
