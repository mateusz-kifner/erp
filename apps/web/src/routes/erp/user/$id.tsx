import { createFileRoute, redirect } from "@tanstack/react-router"

import UsersPage from "@/page-components/erp/user/UsersPage"
import { requireManager } from "@/server/rbac"

/**
 * `/erp/user/$id` — the legacy `pages/erp/user/[id].tsx` re-exported
 * the index page and Next merged the path segment into `router.query.id`;
 * this wrapper route is the TanStack equivalent (same manager role gate
 * as the index route). UsersList pushes these path URLs (legacy
 * behavior).
 *
 * The id passes through as a STRING (no parseInt like the customer
 * route): user ids are varchar(255) UUIDs — recorded on the index route.
 */
export const Route = createFileRoute("/erp/user/$id")({
  beforeLoad: async () => {
    const gate = await requireManager()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: UserIdRoute,
})

function UserIdRoute() {
  const { id } = Route.useParams()
  return <UsersPage id={id} />
}
