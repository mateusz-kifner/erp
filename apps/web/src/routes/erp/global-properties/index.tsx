import { createFileRoute, redirect } from "@tanstack/react-router"

import GlobalPropertiesPage from "@/page-components/erp/global-properties/GlobalPropertiesPage"
import { requireManager } from "@/server/rbac"
import { getQueryAsIntOrNull } from "@/utils/query"

/**
 * `/erp/global-properties` — ported from the legacy
 * `pages/erp/global-properties/index.tsx` (the page body lives in
 * page-components/erp/global-properties/GlobalPropertiesPage.tsx).
 *
 * Legacy URL shapes kept: `?id=N` search here, plus the
 * `/erp/global-properties/:id` path route ($id.tsx) that the legacy
 * `pages/erp/global-properties/[id].tsx` re-export provided. The legacy
 * `getServerSideProps = createRedirectByRole("manager")` became the
 * `beforeLoad` gate below (`requireManager`, src/server/rbac.ts — added in
 * stage C for this page).
 *
 * Structure decision (recorded): same as expense — the list and the `$id`
 * detail live in a `global-properties/` directory as `index.tsx` + `$id.tsx`
 * siblings. See routes/erp/expense/index.tsx for the full record.
 */
export const Route = createFileRoute("/erp/global-properties/")({
  // `id` is OPTIONAL in the search type so `navigate({ to:
  // "/erp/global-properties" })` works without a search argument; the key is
  // OMITTED when there is no id. See routes/erp/expense/index.tsx.
  validateSearch: (search: Record<string, unknown>): { id?: number | null } => {
    const id = getQueryAsIntOrNull(search, "id")
    return id === null ? {} : { id }
  },
  beforeLoad: async () => {
    const gate = await requireManager()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: GlobalPropertiesRoute,
})

function GlobalPropertiesRoute() {
  const { id } = Route.useSearch()
  return <GlobalPropertiesPage id={id ?? null} />
}
