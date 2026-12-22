import { createFileRoute } from "@tanstack/react-router"

import EmailCredentialsPage from "@/page-components/erp/settings/EmailCredentialsPage"
import { getClientConfig } from "@/server/config"

/**
 * `/erp/settings/email-credentials` — ported from the legacy
 * `pages/erp/settings/email-credentials.tsx` (body in
 * page-components/erp/settings/EmailCredentialsPage.tsx).
 *
 * No role gate (legacy had none); the underlying tRPC procedures are
 * employeeProcedure. The loader feeds the demo flag (legacy
 * `env.NEXT_PUBLIC_DEMO` — the form is hidden in demo mode, faithful).
 */
export const Route = createFileRoute("/erp/settings/email-credentials")({
  loader: async () => ({ config: await getClientConfig() }),
  component: EmailCredentialsRoute,
})

function EmailCredentialsRoute() {
  const { config } = Route.useLoaderData()
  return <EmailCredentialsPage config={config} />
}
