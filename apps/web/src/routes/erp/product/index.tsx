import { createFileRoute, redirect } from "@tanstack/react-router"

import ProductsPage from "@/page-components/erp/product/ProductsPage"
import { requireEmployee } from "@/server/rbac"
import { getQueryAsIntOrNull } from "@/utils/query"

/**
 * `/erp/product` — ported from the legacy `pages/erp/product/index.tsx`
 * (the page body lives in page-components/erp/product/ProductsPage.tsx).
 *
 * Legacy URL shapes kept: `?id=N` search here, plus the `/erp/product/:id`
 * path route (routes/erp/product/$id.tsx) that the legacy
 * `pages/erp/product/[id].tsx` re-export provided. The legacy
 * `getServerSideProps = createRedirectByRole("employee")` became the
 * `beforeLoad` gate below (src/server/rbac.ts).
 *
 * Structure decision (recorded): the list and the `$id` detail live in a
 * `product/` directory as `index.tsx` + `$id.tsx` siblings — NOT as
 * `product.tsx` + `product.$id.tsx`. The dot-suffix form makes the list
 * route the PARENT of the detail route, and a parent's component only
 * renders its child through `<Outlet/>`; without one, `/erp/product/:id`
 * matched the child but kept rendering the parent's list view with a null
 * id (the ProductEditable never mounted — found during runtime
 * verification). Index siblings avoid the parent/child trap entirely; each
 * leaf owns its own role gate, matching the legacy per-page gSSP.
 */
export const Route = createFileRoute("/erp/product/")({
  // `id` is OPTIONAL in the search type so `navigate({ to: "/erp/product" })`
  // works without a search argument (legacy pushed the bare URL); absent
  // `?id` still parses to null via getQueryAsIntOrNull. The key is OMITTED
  // when there is no id: TanStack Start's SSR canonicalizes the URL against
  // the validated search and would otherwise rewrite every bare visit to
  // `/erp/product?id=null` (an extra 307 hop the legacy app never did).
  // Route components read `id ?? null`, so the data semantics are unchanged.
  validateSearch: (search: Record<string, unknown>): { id?: number | null } => {
    const id = getQueryAsIntOrNull(search, "id")
    return id === null ? {} : { id }
  },
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: ProductRoute,
})

function ProductRoute() {
  const { id } = Route.useSearch()
  return <ProductsPage id={id ?? null} />
}
