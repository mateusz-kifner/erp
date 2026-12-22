import { Link } from "@tanstack/react-router"

import { TestPageShell } from "./layout"
import { getTestPage } from "./registry"

/** The /test/:component page — resolves the slug from the registry. */
export function TestComponentPage({ slug }: { slug: string }) {
  const meta = getTestPage(slug)

  if (meta === undefined) {
    return (
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">
          Unknown component
        </h1>
        <p className="text-sm text-muted-foreground">
          No test page registered for “
          <span className="font-medium text-foreground">{slug}</span>”.
        </p>
        <Link
          to="/test"
          className="w-fit text-sm text-primary underline-offset-4 hover:underline"
        >
          Back to all components
        </Link>
      </div>
    )
  }

  const Component = meta.Component

  return (
    <TestPageShell meta={meta}>
      <Component />
    </TestPageShell>
  )
}