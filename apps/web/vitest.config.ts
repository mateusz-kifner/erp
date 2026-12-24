import { defineConfig } from "vitest/config"
import viteReact from "@vitejs/plugin-react"

// The first app-level test runner (step 6.8, stage S5; plan §6/§7-S5 —
// "stand up the app-side test infrastructure once, before the first
// DOM-level stage"). Scoped to the SVG editor surface for now.
//
// Pattern copied from packages/ui — the repo's jsdom precedent (vitest +
// jsdom environment, setup file, src-only include) — plus two pieces from
// the app's own vite.config.ts: tsconfigPaths (so tests can import app
// modules via `@/`) and the react plugin (so the .tsx component tests that
// land from S6 onward transform exactly like the app does).
export default defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [viteReact()],
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    // Only src — the packages/ui rationale verbatim: vitest's default
    // include would otherwise pick up test-ish files outside the app
    // source (dist/, config files).
    include: ["src/**/*.test.{ts,tsx}"],
  },
})
