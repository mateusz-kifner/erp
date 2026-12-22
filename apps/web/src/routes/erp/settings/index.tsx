import { createFileRoute } from "@tanstack/react-router"

import SettingsPage from "@/page-components/erp/settings/SettingsPage"
import { getClientConfig } from "@/server/config"

/**
 * `/erp/settings` — ported from the legacy
 * `pages/erp/settings/index.tsx` (the page body lives in
 * page-components/erp/settings/SettingsPage.tsx).
 *
 * No role gate: the legacy page's getServerSideProps (iron-session) was
 * commented out — the route is public and degrades to the sign-out-only
 * fallback card without a session, faithful (recorded on the page
 * component).
 *
 * The loader feeds the page's demo flag from the getClientConfig server
 * function (src/server/config.ts) — the counterpart of the legacy
 * client-readable `env.NEXT_PUBLIC_DEMO` (the new app's env module is
 * server-only).
 */
export const Route = createFileRoute("/erp/settings/")({
  loader: async () => ({ config: await getClientConfig() }),
  component: SettingsRoute,
})

function SettingsRoute() {
  const { config } = Route.useLoaderData()
  return <SettingsPage config={config} />
}
