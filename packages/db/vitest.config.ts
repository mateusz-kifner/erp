import { defineConfig } from "vitest/config";

// Test-purge (2026-12-26): src-only include — the packages/ui rationale
// verbatim. This package had NO vitest config, so vitest's default include
// picked up the compiled dist/*.test.js copies of these same tests as well,
// running every db test twice per run (5 files executed instead of 3).
// The src files are the source of truth; the dist copies are build artifacts.
export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
});