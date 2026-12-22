import { createFileRoute, redirect } from "@tanstack/react-router"

import UsersPage from "@/page-components/erp/user/UsersPage"
import { requireManager } from "@/server/rbac"
import { getQueryAsStringOrNull } from "@/utils/query"

/**
 * `/erp/user` — ported from the legacy `pages/erp/user/index.tsx`
 * (the page body lives in page-components/erp/user/UsersPage.tsx).
 *
 * Legacy URL shapes kept: `?id=<uuid>` search here, plus the
 * `/erp/user/:id` path route (routes/erp/user/$id.tsx) that the legacy
 * `pages/erp/user/[id].tsx` re-export provided. The legacy
 * `getServerSideProps = createRedirectByRole("manager")` became the
 * `beforeLoad` gate below (requireManager, src/server/rbac.ts).
 *
 * String ids (recorded): user ids are varchar(255) STRINGS (UUIDs), so
 * the search validator uses `getQueryAsStringOrNull` — the numeric
 * `getQueryAsIntOrNull` used by the customer/product routes would
 * mangle them. This is also why `getQueryAsStringOrNull` came back with
 * this stage (src/utils/query.ts).
 *
 * Structure decision (recorded): same as customer/product/order — the
 * list and the `$id` detail live in a `user/` directory as `index.tsx`
 * + `$id.tsx` siblings, NOT as `user.tsx` + `user.$id.tsx`. See
 * routes/erp/product/index.tsx for the full record.
 */
export const Route = createFileRoute("/erp/user/")({
  // `id` is OPTIONAL in the search type so `navigate({ to:
  // "/erp/user" })` works without a search argument; the key is
  // OMITTED when there is no id (TanStack Start's SSR canonicalizes the
  // URL against the validated search). Route components read
  // `id ?? null`. See routes/erp/product/index.tsx for the full record.
  validateSearch: (search: Record<string, unknown>): { id?: string | null } => {
    const id = getQueryAsStringOrNull(search, "id")
    return id === null ? {} : { id }
  },
  beforeLoad: async () => {
    const gate = await requireManager()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: UserRoute,
})

function UserRoute() {
  const { id } = Route.useSearch()
  return <UsersPage id={id ?? null} />
}
