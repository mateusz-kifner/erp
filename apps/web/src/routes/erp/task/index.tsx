import { createFileRoute, redirect } from "@tanstack/react-router"

import TasksPage from "@/page-components/erp/task/TasksPage"
import { requireEmployee } from "@/server/rbac"
import { getQueryAsIntOrNull } from "@/utils/query"

/**
 * `/erp/task` — ported from the legacy `pages/erp/task/index.tsx` (the
 * page body lives in page-components/erp/task/TasksPage.tsx).
 *
 * Legacy URL shapes kept: `?id=N` search here, plus the `/erp/task/:id`
 * path route (routes/erp/task/$id.tsx) that the legacy
 * `pages/erp/task/[id].tsx` re-export provided. The legacy
 * `getServerSideProps = createRedirectByRole("employee")` became the
 * `beforeLoad` gate below (src/server/rbac.ts).
 *
 * Structure decision (recorded): same as product/order/expense — the
 * list and the `$id` detail live in a `task/` directory as `index.tsx` +
 * `$id.tsx` siblings. See routes/erp/product/index.tsx for the full
 * record.
 *
 * Domain note (recorded, stage B): task has NO tRPC router of its own —
 * the legacy task pages are views over the order domain (order.getById /
 * getRelated* + session.me). This is the target the `/erp` interstitial
 * redirects to (routes/erp/index.tsx).
 */
export const Route = createFileRoute("/erp/task/")({
  // `id` is OPTIONAL in the search type so `navigate({ to:
  // "/erp/task" })` works without a search argument; the key is OMITTED
  // when there is no id (TanStack Start's SSR canonicalizes the URL
  // against the validated search). Route components read `id ?? null`.
  // See routes/erp/product/index.tsx for the full record.
  validateSearch: (search: Record<string, unknown>): { id?: number | null } => {
    const id = getQueryAsIntOrNull(search, "id")
    return id === null ? {} : { id }
  },
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: TaskRoute,
})

function TaskRoute() {
  const { id } = Route.useSearch()
  return <TasksPage id={id ?? null} />
}
