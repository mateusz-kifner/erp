import { createFileRoute, redirect } from "@tanstack/react-router"

import ExpensePage from "@/page-components/erp/expense/ExpensePage"
import { requireEmployee } from "@/server/rbac"
import { getQueryAsIntOrNull } from "@/utils/query"

/**
 * `/erp/expense` — ported from the legacy `pages/erp/expense/index.tsx`
 * (the page body lives in page-components/erp/expense/ExpensePage.tsx).
 *
 * Legacy URL shapes kept: `?id=N` search here, plus the
 * `/erp/expense/:id` path route (routes/erp/expense/$id.tsx) that the
 * legacy `pages/erp/expense/[id].tsx` re-export provided. The legacy
 * `getServerSideProps = createRedirectByRole("employee")` became the
 * `beforeLoad` gate below (src/server/rbac.ts).
 *
 * Structure decision (recorded): same as product/order/customer — the
 * list and the `$id` detail live in an `expense/` directory as
 * `index.tsx` + `$id.tsx` siblings. See routes/erp/product/index.tsx for
 * the full record.
 */
export const Route = createFileRoute("/erp/expense/")({
  // `id` is OPTIONAL in the search type so `navigate({ to:
  // "/erp/expense" })` works without a search argument; the key is
  // OMITTED when there is no id (TanStack Start's SSR canonicalizes the
  // URL against the validated search). Route components read
  // `id ?? null`. See routes/erp/product/index.tsx for the full record.
  validateSearch: (search: Record<string, unknown>): { id?: number | null } => {
    const id = getQueryAsIntOrNull(search, "id")
    return id === null ? {} : { id }
  },
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: ExpenseRoute,
})

function ExpenseRoute() {
  const { id } = Route.useSearch()
  return <ExpensePage id={id ?? null} />
}
