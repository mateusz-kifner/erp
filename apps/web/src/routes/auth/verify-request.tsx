import { createFileRoute } from "@tanstack/react-router"

import VerifyRequestPage from "@/page-components/auth/VerifyRequestPage"
import { getHost, getClientConfig } from "@/server/config"

/**
 * `/auth/verify-request` — ported from the legacy
 * `pages/auth/verify-request.tsx` (body in
 * page-components/auth/VerifyRequestPage.tsx).
 *
 * The legacy `getServerSideProps` did two things: a DEMO redirect
 * (now a client-side effect in the page — the router cannot navigate
 * to the API server route, recorded on the component) and a `host`
 * prop from the request headers. The loader feeds both here: the
 * getClientConfig server function (demo flag + organization name) and
 * getHost (the request Host header, for the host display link).
 */
export const Route = createFileRoute("/auth/verify-request")({
  loader: async () => ({
    config: await getClientConfig(),
    host: await getHost(),
  }),
  component: VerifyRequestRoute,
})

function VerifyRequestRoute() {
  const { config, host } = Route.useLoaderData()
  return <VerifyRequestPage config={config} host={host} />
}
