import { createFileRoute, redirect } from "@tanstack/react-router"

import OrdersPage from "@/page-components/erp/order/OrdersPage"
import { requireEmployee } from "@/server/rbac"
import { getQueryAsIntOrNull } from "@/utils/query"

/**
 * `/erp/order` — ported from the legacy `pages/erp/order/index.tsx` (the
 * page body lives in page-components/erp/order/OrdersPage.tsx).
 *
 * Legacy URL shapes kept: `?id=N` search here, plus the `/erp/order/:id`
 * path route (routes/erp/order/$id.tsx) that the legacy
 * `pages/erp/order/[id].tsx` re-export provided — OrderAddModal and
 * OrderList push those path URLs. The legacy
 * `getServerSideProps = createRedirectByRole("employee")` became the
 * `beforeLoad` gate below (src/server/rbac.ts).
 *
 * Structure decision (recorded): the list and the `$id` detail live in an
 * `order/` directory as `index.tsx` + `$id.tsx` siblings — NOT as
 * `order.tsx` + `order.$id.tsx`. The dot-suffix form makes the list route
 * the PARENT of the detail route, and a parent's component only renders
 * its child through `<Outlet/>`; without one, `/erp/order/:id` matched the
 * child but kept rendering the parent's list view with a null id (the
 * detail tabs never mounted — found during runtime verification). Index
 * siblings avoid the parent/child trap entirely; each leaf owns its own
 * role gate, matching the legacy per-page gSSP.
 */
export const Route = createFileRoute("/erp/order/")({
  // `id` is OPTIONAL in the search type on purpose: it makes
  // `navigate({ to: "/erp/order" })` legal without a search argument (the
  // legacy `router.push("/erp/order")` went to the bare URL — a required
  // search key would force `search: { id: null }` and serialize a stray
  // `?id=`). Absent `?id` still parses to null via getQueryAsIntOrNull.
  // The key is OMITTED when there is no id: TanStack Start's SSR
  // canonicalizes the URL against the validated search and would otherwise
  // rewrite every bare visit to `/erp/order?id=null` (an extra 307 hop the
  // legacy app never did). Route components read `id ?? null`, so the data
  // semantics are unchanged.
  validateSearch: (search: Record<string, unknown>): { id?: number | null } => {
    const id = getQueryAsIntOrNull(search, "id")
    return id === null ? {} : { id }
  },
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: OrderRoute,
})

function OrderRoute() {
  const { id } = Route.useSearch()
  return <OrdersPage id={id ?? null} />
}
