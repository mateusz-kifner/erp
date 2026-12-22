// Ported from the legacy `src/pages/auth/signin-redirect.tsx` — stage F.
//
// The legacy page watched the NextAuth `useSession()` status and pushed
// the user to "/" (authenticated) or called `signIn()` with no
// provider (unauthenticated — NextAuth then landed on the configured
// sign-in page, `pages.signIn: "/auth/signin"`).
//
// Port decisions (recorded):
// - better-auth's `useSession()` has no `status` string — the mapping is
//   `isPending` (legacy "loading": render and wait) vs `session?.user`.
// - `void signIn()` (no provider) becomes a router navigate to
//   /auth/signin — the same destination the legacy NextAuth config
//   pointed at.
import { useEffect } from "react"
import { useNavigate } from "@tanstack/react-router"

import { authClient } from "@/lib/auth-client"

function SignInRedirectPage() {
  const navigate = useNavigate()
  const { data: session, isPending } = authClient.useSession()

  useEffect(() => {
    if (isPending) return
    if (session?.user) {
      void navigate({ to: "/" })
    } else {
      void navigate({ to: "/auth/signin" })
    }
  }, [session, isPending, navigate])

  return (
    <div className="flex justify-center pt-10 font-bold">Redirecting...</div>
  )
}

export default SignInRedirectPage
