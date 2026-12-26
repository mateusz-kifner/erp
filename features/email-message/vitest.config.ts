import { defineConfig } from "vitest/config";

// Test-purge (2026-12-26): src-only include — the packages/ui rationale
// verbatim. This package had NO vitest config, so vitest's default include
// picked up the compiled dist/*.test.js copies of these same tests as well,
// running every email-message test twice per run (14 files executed instead
// of 7; the db-gated integration files skipped twice too). The src files are
// the source of truth; the dist copies are build artifacts.
export default defineConfig({
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
});