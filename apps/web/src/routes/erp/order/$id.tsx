import { createFileRoute, redirect } from "@tanstack/react-router"

import OrdersPage from "@/page-components/erp/order/OrdersPage"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/order/$id` — the legacy `pages/erp/order/[id].tsx` re-exported the
 * index page and Next merged the path segment into `router.query.id`; this
 * wrapper route is the TanStack equivalent (same role gate as the index
 * route). OrderList row clicks and OrderAddModal land here.
 */
export const Route = createFileRoute("/erp/order/$id")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: OrderIdRoute,
})

function OrderIdRoute() {
  const { id } = Route.useParams()
  const parsed = Number.parseInt(id)
  return <OrdersPage id={Number.isNaN(parsed) ? null : parsed} />
}
