import { createFileRoute, redirect } from "@tanstack/react-router"

import ProductsPage from "@/page-components/erp/product/ProductsPage"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/product/$id` — the legacy `pages/erp/product/[id].tsx` re-exported
 * the index page and Next merged the path segment into `router.query.id`;
 * this wrapper route is the TanStack equivalent (same role gate as the
 * index route).
 */
export const Route = createFileRoute("/erp/product/$id")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: ProductIdRoute,
})

function ProductIdRoute() {
  const { id } = Route.useParams()
  const parsed = Number.parseInt(id)
  return <ProductsPage id={Number.isNaN(parsed) ? null : parsed} />
}
