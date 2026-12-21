import { defineConfig } from "vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  // The repo root still owns the legacy Next.js app's postcss.config.cjs
  // (Tailwind 3 + autoprefixer). PostCSS config discovery walks upward out
  // of this package and would pick it up, choking on Tailwind 4 syntax
  // (`@layer base` without `@tailwind base`). An inline empty config
  // shadows any file-based config; Tailwind 4 runs via @tailwindcss/vite.
  css: { postcss: { plugins: [] } },
  plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
})

export default config
