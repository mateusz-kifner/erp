import { createFileRoute, redirect } from "@tanstack/react-router"

import CustomersPage from "@/page-components/erp/customer/CustomersPage"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/customer/$id` — the legacy `pages/erp/customer/[id].tsx` re-exported
 * the index page and Next merged the path segment into `router.query.id`;
 * this wrapper route is the TanStack equivalent (same role gate as the
 * index route). CustomersList pushes these path URLs (legacy behavior).
 */
export const Route = createFileRoute("/erp/customer/$id")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: CustomerIdRoute,
})

function CustomerIdRoute() {
  const { id } = Route.useParams()
  const parsed = Number.parseInt(id)
  return <CustomersPage id={Number.isNaN(parsed) ? null : parsed} />
}
