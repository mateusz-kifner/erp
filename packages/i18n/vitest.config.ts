import { defineConfig } from "vitest/config";

// Test-purge (2026-12-26): src-only include — the packages/ui rationale
// verbatim. This package had NO vitest config, so vitest's default include
// picked up the compiled dist/i18n.test.js copy of the src test as well,
// running every i18n test twice per run (2 files executed instead of 1).
// The src file is the source of truth; the dist copy is a build artifact.
export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
});