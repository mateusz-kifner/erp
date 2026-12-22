import { lazy } from "react"
import { createFileRoute } from "@tanstack/react-router"

import ErrorPage from "@/components/ErrorPage"

// DEV-gated: import.meta.env.DEV is statically false in production builds,
// so the lazy() call and the dynamic import are eliminated (see
// routes/test/route.tsx for the full exclusion mechanism).
const TestComponentPage = import.meta.env.DEV
  ? lazy(() =>
      import("@bluevoid/test-pages").then((m) => ({
        default: m.TestComponentPage,
      }))
    )
  : null

export const Route = createFileRoute("/test/$component")({
  component: TestComponent,
})

function TestComponent() {
  const { component } = Route.useParams()
  if (TestComponentPage === null) {
    return <ErrorPage statusCode={404} />
  }
  return <TestComponentPage slug={component} />
}
