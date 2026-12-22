import { Link } from "@tanstack/react-router"

import { testPages } from "./registry"

/** The /test index — one link per component page (charger-configurator /test pattern). */
export function TestPagesIndex() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6 pb-24">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          @bluevoid/ui — component test pages
        </h1>
        <p className="text-sm text-muted-foreground">
          One page per component, dev-only (the charger-configurator /test
          pattern). {testPages.length} pages, every demo rendering the real
          component from the package's public exports.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {testPages.map((page) => (
          <Link
            key={page.slug}
            to="/test/$component"
            params={{ component: page.slug }}
            className="flex flex-col gap-1 rounded-lg border bg-card p-3 transition-colors hover:bg-accent"
          >
            <span className="font-medium">{page.title}</span>
            {page.description !== undefined && (
              <span className="line-clamp-2 text-xs text-muted-foreground">
                {page.description}
              </span>
            )}
          </Link>
        ))}
      </div>
    </div>
  )
}