import { createFileRoute } from "@tanstack/react-router"

import EmailCredentialsPage from "@/page-components/erp/settings/EmailCredentialsPage"
import { getClientConfig } from "@/server/config"
import { getQueryAsStringOrNull } from "@/utils/query"

/**
 * `/erp/settings/email-credentials` — ported from the legacy
 * `pages/erp/settings/email-credentials.tsx` (body in
 * page-components/erp/settings/EmailCredentialsPage.tsx).
 *
 * No role gate (legacy had none); the underlying tRPC procedures are
 * employeeProcedure. The loader feeds the demo flag (legacy
 * `env.NEXT_PUBLIC_DEMO` — the form is hidden in demo mode, faithful).
 *
 * Step 6.4 stage S15 (plan §5.3, §7 row S15): the Google OAuth callback
 * routes (S11) 302 back HERE with `?google_oauth=<reason>` (the reason
 * set is S11's contract — see ./googleOAuthResult). The search validator
 * keeps the param for exactly one render; the page fires the mapped toast
 * and strips it (replace). Absent/empty => no key — BUT the validator's
 * dropped key does NOT vanish: TanStack Router (router-core 1.172.0,
 * router.js match pipeline) MERGES the validated search into the raw
 * search (`match.search = {...parentSearch, ...strictSearch}`), so
 * `?google_oauth=` still reaches useSearch as `""` (and `?google_oauth=null`
 * as `null` — the default parser JSON-parses it). The route seam therefore
 * normalizes empty/null to undefined so the page's `=== undefined` guard
 * skips them (measured: empty param fired the generic error toast before
 * this normalization, contradicting this very contract).
 */
export const Route = createFileRoute("/erp/settings/email-credentials")({
  loader: async () => ({ config: await getClientConfig() }),
  validateSearch: (
    search: Record<string, unknown>
  ): { google_oauth?: string } => {
    const reason = getQueryAsStringOrNull(search, "google_oauth")
    return reason === null ? {} : { google_oauth: reason }
  },
  component: EmailCredentialsRoute,
})

function EmailCredentialsRoute() {
  const { config } = Route.useLoaderData()
  const { google_oauth: googleOAuthResult } = Route.useSearch()
  return (
    <EmailCredentialsPage
      config={config}
      // `|| undefined`: the router merges the raw search OVER the validated
      // search's dropped keys (see the docblock), so "" (from `?google_oauth=`
      // or `?google_oauth`) and null (from `?google_oauth=null`) survive to
      // here. The page's effect only skips undefined — without this, an empty
      // param fires the generic error toast the validator documented away.
      googleOAuthResult={googleOAuthResult || undefined}
    />
  )
}
