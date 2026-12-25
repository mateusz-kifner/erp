import { defineConfig } from "vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const config = defineConfig({
  // Bind the dev/preview server on ALL interfaces, not just the localhost
  // the default resolves to (on this machine `localhost` binds ::1 only,
  // which made the app unreachable from LAN devices — the operator debugs
  // via http://192.168.1.115:3000). Demo mode is the only auth surface
  // that exists without env credentials, and the dev server is a dev
  // tool; revisit if a deployment ever serves this config directly.
  server: { host: true },
  resolve: {
    tsconfigPaths: true,
    // The dev-only /test route (step 3) dynamically imports
    // @bluevoid/test-pages → @bluevoid/ui, whose `^1.1.x` radix ranges have
    // drifted above this app's pinned versions (e.g. react-popover 1.4.1 vs
    // the pinned 1.1.1). Vite's dep optimizer keys prebundled deps by package
    // NAME, so the newer copy won the prebundle for every importer — while
    // SSR externalizes and resolves the app's pinned copy. The version split
    // produced one attribute hydration mismatch per page (react-popover
    // 1.4.x renders `aria-controls` only while open, 1.1.x always — the
    // Navigation.tsx:153 PopoverTrigger mismatch on every /erp page).
    // Dedupe pins client resolution to this app's node_modules (the versions
    // the lockfile and production builds already use), so SSR and client
    // agree. @bluevoid/ui's popover wrapper uses only Root/Trigger/Content/
    // Anchor — present in the pinned versions — so the /test surface is
    // unaffected. If new radix drift appears, add the package here.
    dedupe: [
      "@radix-ui/react-accordion",
      "@radix-ui/react-alert-dialog",
      "@radix-ui/react-aspect-ratio",
      "@radix-ui/react-collapsible",
      "@radix-ui/react-context-menu",
      "@radix-ui/react-popover",
      "@radix-ui/react-switch",
    ],
  },
  // The repo root still owns the legacy Next.js app's postcss.config.cjs
  // (Tailwind 3 + autoprefixer). PostCSS config discovery walks upward out
  // of this package and would pick it up, choking on Tailwind 4 syntax
  // (`@layer base` without `@tailwind base`). An inline empty config
  // shadows any file-based config; Tailwind 4 runs via @tailwindcss/vite.
  css: { postcss: { plugins: [] } },
  plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
})

export default config
