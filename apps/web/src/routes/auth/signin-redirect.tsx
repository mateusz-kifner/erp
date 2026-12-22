import { createFileRoute } from "@tanstack/react-router"

import SignInRedirectPage from "@/page-components/auth/SignInRedirectPage"

/**
 * `/auth/signin-redirect` — ported from the legacy
 * `pages/auth/signin-redirect.tsx` (body in
 * page-components/auth/SignInRedirectPage.tsx).
 *
 * No gate and no loader: the page's whole job is to observe the
 * session client-side and bounce to "/" (signed in) or /auth/signin
 * (not). The legacy page had no getServerSideProps either.
 */
export const Route = createFileRoute("/auth/signin-redirect")({
  component: SignInRedirectRoute,
})

function SignInRedirectRoute() {
  return <SignInRedirectPage />
}
