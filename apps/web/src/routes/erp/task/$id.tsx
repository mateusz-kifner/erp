import { createFileRoute, redirect } from "@tanstack/react-router"

import TasksPage from "@/page-components/erp/task/TasksPage"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/task/$id` — the legacy `pages/erp/task/[id].tsx` re-exported the
 * index page and Next merged the path segment into `router.query.id`;
 * this wrapper route is the TanStack equivalent (same role gate as the
 * index route). This is the URL the `/erp` interstitial and the legacy
 * navigation drawer target.
 */
export const Route = createFileRoute("/erp/task/$id")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: TaskIdRoute,
})

function TaskIdRoute() {
  const { id } = Route.useParams()
  const parsed = Number.parseInt(id)
  return <TasksPage id={Number.isNaN(parsed) ? null : parsed} />
}
