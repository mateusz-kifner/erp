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
 * and strips it (replace). Absent/empty => no key (the SSR canonicalizes
 * against the validated search — the /erp/user route precedent).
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
      googleOAuthResult={googleOAuthResult}
    />
  )
}
