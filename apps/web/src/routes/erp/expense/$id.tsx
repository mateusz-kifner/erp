import { createFileRoute, redirect } from "@tanstack/react-router"

import ExpensePage from "@/page-components/erp/expense/ExpensePage"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/expense/$id` — the legacy `pages/erp/expense/[id].tsx` re-exported
 * the index page and Next merged the path segment into `router.query.id`;
 * this wrapper route is the TanStack equivalent (same role gate as the
 * index route). ExpenseList and ExpenseAddModal push these path URLs
 * (legacy behavior).
 */
export const Route = createFileRoute("/erp/expense/$id")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: ExpenseIdRoute,
})

function ExpenseIdRoute() {
  const { id } = Route.useParams()
  const parsed = Number.parseInt(id)
  return <ExpensePage id={Number.isNaN(parsed) ? null : parsed} />
}
