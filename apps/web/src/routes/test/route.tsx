import { Suspense } from "react"
import {
  ClientOnly,
  Outlet,
  createFileRoute,
  notFound,
} from "@tanstack/react-router"

import ErrorPage from "@/components/ErrorPage"

// DEV-ONLY test surface (step 3, stage 2): packages/test-pages renders at
// /test in development, mirroring the charger-configurator /test pattern.
//
// Production exclusion mechanism: every child of this layout loads the
// harness via `import.meta.env.DEV ? lazy(() => import(...)) : null`.
// Vite replaces import.meta.env.DEV with `false` in production builds, so
// those lazy() calls and dynamic imports are dead code — Rollup eliminates
// them (and the whole @bluevoid/test-pages module graph) from the client
// AND server bundles (proof: the built route chunks contain only the 404
// fallback below). This layout additionally throws notFound() in production,
// so /test and /test/* answer with a real HTTP 404 there.
export const Route = createFileRoute("/test")({
  loader: () => {
    if (!import.meta.env.DEV) {
      // Production: a loader-thrown notFound() is the documented way to
      // turn a matched route into a real HTTP 404 in TanStack Start SSR.
      throw notFound()
    }
  },
  component: TestLayout,
})

function TestLayout() {
  if (!import.meta.env.DEV) {
    return <ErrorPage statusCode={404} />
  }
  // ClientOnly: some pages read localStorage during render (ColorSwatches,
  // useColorScheme) — they must not run on the server. The fallback keeps
  // SSR output clean; the lazy chunks load after hydration.
  return (
    <ClientOnly fallback={null}>
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </ClientOnly>
  )
}
