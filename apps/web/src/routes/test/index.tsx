import { lazy } from "react"
import { createFileRoute } from "@tanstack/react-router"

import ErrorPage from "@/components/ErrorPage"

// DEV-gated: import.meta.env.DEV is statically false in production builds,
// so the lazy() call and the dynamic import are eliminated (see
// routes/test/route.tsx for the full exclusion mechanism).
const TestPagesIndex = import.meta.env.DEV
  ? lazy(() =>
      import("@bluevoid/test-pages").then((m) => ({
        default: m.TestPagesIndex,
      }))
    )
  : null

export const Route = createFileRoute("/test/")({
  component: TestIndex,
})

function TestIndex() {
  if (TestPagesIndex === null) {
    return <ErrorPage statusCode={404} />
  }
  return <TestPagesIndex />
}
