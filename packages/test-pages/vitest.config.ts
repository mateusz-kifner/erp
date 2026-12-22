import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    // Only src: the build config would otherwise emit dist/smoke.test.js,
    // and vitest's default include picks that up too — doubling every
    // test count (53 -> 106).
    include: ["src/**/*.test.{ts,tsx}"],
  },
})