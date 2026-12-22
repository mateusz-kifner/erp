import { createFileRoute } from "@tanstack/react-router"

import AuthErrorPage from "@/page-components/auth/AuthErrorPage"
import { getClientConfig } from "@/server/config"

/**
 * `/auth/error` — ported from the legacy `pages/auth/error.tsx` (the
 * NextAuth `pages.error` landing page; better-auth's
 * `onAPIError.errorURL` points browser flows here — body in
 * page-components/auth/AuthErrorPage.tsx).
 *
 * No gate: the legacy page had no getServerSideProps (it is exactly
 * where failed sign-ins land). The loader feeds the organization name
 * (legacy read the client-readable `env.NEXT_PUBLIC_ORGANIZATION_NAME`;
 * the new app's env module is server-only).
 */
export const Route = createFileRoute("/auth/error")({
  loader: async () => ({ config: await getClientConfig() }),
  component: AuthErrorRoute,
})

function AuthErrorRoute() {
  const { config } = Route.useLoaderData()
  return <AuthErrorPage config={config} />
}
