import { createFileRoute, redirect } from "@tanstack/react-router"

import CustomersPage from "@/page-components/erp/customer/CustomersPage"
import { requireEmployee } from "@/server/rbac"
import { getQueryAsIntOrNull } from "@/utils/query"

/**
 * `/erp/customer` — ported from the legacy `pages/erp/customer/index.tsx`
 * (the page body lives in
 * page-components/erp/customer/CustomersPage.tsx).
 *
 * Legacy URL shapes kept: `?id=N` search here, plus the
 * `/erp/customer/:id` path route (routes/erp/customer/$id.tsx) that the
 * legacy `pages/erp/customer/[id].tsx` re-export provided. The legacy
 * `getServerSideProps = createRedirectByRole("employee")` became the
 * `beforeLoad` gate below (src/server/rbac.ts).
 *
 * Structure decision (recorded): same as product/order — the list and the
 * `$id` detail live in a `customer/` directory as `index.tsx` + `$id.tsx`
 * siblings, NOT as `customer.tsx` + `customer.$id.tsx` (the dot-suffix
 * form makes the list route the PARENT of the detail route, which only
 * renders its child through `<Outlet/>`). See routes/erp/product/index.tsx
 * for the full record.
 */
export const Route = createFileRoute("/erp/customer/")({
  // `id` is OPTIONAL in the search type so `navigate({ to:
  // "/erp/customer" })` works without a search argument; the key is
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
  component: CustomerRoute,
})

function CustomerRoute() {
  const { id } = Route.useSearch()
  return <CustomersPage id={id ?? null} />
}
