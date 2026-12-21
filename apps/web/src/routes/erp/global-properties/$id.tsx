import { createFileRoute, redirect } from "@tanstack/react-router"

import GlobalPropertiesPage from "@/page-components/erp/global-properties/GlobalPropertiesPage"
import { requireManager } from "@/server/rbac"

/**
 * `/erp/global-properties/$id` — the legacy
 * `pages/erp/global-properties/[id].tsx` re-exported the index page and
 * Next merged the path segment into `router.query.id`; this wrapper route
 * is the TanStack equivalent (same manager gate as the index route).
 * GlobalPropertiesList and GlobalPropertiesAddModal push these path URLs
 * (legacy behavior).
 */
export const Route = createFileRoute("/erp/global-properties/$id")({
  beforeLoad: async () => {
    const gate = await requireManager()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: GlobalPropertiesIdRoute,
})

function GlobalPropertiesIdRoute() {
  const { id } = Route.useParams()
  const parsed = Number.parseInt(id)
  return <GlobalPropertiesPage id={Number.isNaN(parsed) ? null : parsed} />
}
