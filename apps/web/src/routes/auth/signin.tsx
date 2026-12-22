import { createFileRoute, redirect } from "@tanstack/react-router"

import SigninPage from "@/page-components/auth/SigninPage"
import { getClientConfig, requireSignedOut } from "@/server/config"
import { getQueryAsStringOrNull } from "@/utils/query"

/**
 * `/auth/signin` — ported from the legacy `pages/auth/signin.tsx`
 * (the page body lives in page-components/auth/SigninPage.tsx).
 *
 * Legacy URL shapes kept: `?error=<SignInErrorTypes>`, `?callbackUrl=`
 * and `?email=` query params (NextAuth redirected here with them);
 * read through the same getQueryAsStringOrNull helper the /erp pages
 * use (array values take the first — legacy's `Array.isArray(email) ?
 * email[0] : email`).
 *
 * The legacy `getServerSideProps` session check ("already logged in?
 * redirect to /") became the `beforeLoad` gate (requireSignedOut,
 * src/server/config.ts). The loader feeds the page the getClientConfig
 * server function (demo flag, organization name, provider wiring —
 * the replacement for the legacy `getProviders()` round-trip,
 * recorded on src/server/config.ts).
 */
export const Route = createFileRoute("/auth/signin")({
  loader: async () => ({ config: await getClientConfig() }),
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    error?: string | null
    callbackUrl?: string | null
    email?: string | null
  } => {
    const error = getQueryAsStringOrNull(search, "error")
    const callbackUrl = getQueryAsStringOrNull(search, "callbackUrl")
    const email = getQueryAsStringOrNull(search, "email")
    return {
      ...(error !== null ? { error } : {}),
      ...(callbackUrl !== null ? { callbackUrl } : {}),
      ...(email !== null ? { email } : {}),
    }
  },
  beforeLoad: async () => {
    const gate = await requireSignedOut()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: SigninRoute,
})

function SigninRoute() {
  const { config } = Route.useLoaderData()
  const { error, callbackUrl, email } = Route.useSearch()
  return (
    <SigninPage
      config={config}
      error={error ?? null}
      callbackUrl={callbackUrl ?? null}
      email={email ?? null}
    />
  )
}
