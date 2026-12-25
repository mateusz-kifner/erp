// Ported from the legacy `src/pages/auth/error.tsx` (the NextAuth
// `pages.error` landing page — better-auth's `onAPIError.errorURL`
// points browser flows here, src/server/auth.ts) — stage F.
//
// Port decisions (recorded):
//
// - The legacy auto-redirect effect (unauthenticated -> signIn(),
//   authenticated -> "/") is DROPPED: it made the error card
//   unreachable for exactly the users who need it (the effect fired
//   before the card could be acted on, bouncing everyone away). The
//   card is the page's purpose; it now stays. Recorded deviation.
// - BUG FIX: legacy `clearLocalData` called `localStorage.get(...)` —
//   not a function — so BOTH button handlers threw before doing
//   anything (the buttons were dead in legacy). Fixed to `getItem`,
//   the evident intent. The `setItem("user-theme", undefined)` legacy
//   follow-up is skipped when no theme was stored (stores the string
//   "null" otherwise — same effective theme, cleaner state).
// - `signOut({ callbackUrl: "/" })` -> `authClient.signOut()` plus an
//   explicit router navigate (better-auth's signOut does not redirect);
//   the legacy 1ms `setTimeout(signIn)` race workaround is gone — the
//   navigate to /auth/signin replaces it.
// - `env.NEXT_PUBLIC_ORGANIZATION_NAME` (client-readable t3-env in
//   legacy) -> the `config.organizationName` prop (getClientConfig
//   server function via the route loader; the new app's env module is
//   server-only).
import { useNavigate } from "@tanstack/react-router"
import { useTranslation } from "@bluevoid/i18n"

import Button from "@/components/ui/Button"
import { authClient } from "@/lib/auth-client"
import type { ClientConfig } from "@/server/config"

function clearLocalData() {
  // Legacy bug fix: `localStorage.get` -> `getItem` (see the record above).
  const userTheme = localStorage.getItem("user-theme")
  localStorage.clear()
  sessionStorage.clear()
  if (userTheme !== null) {
    localStorage.setItem("user-theme", userTheme)
  }
}

interface AuthErrorPageProps {
  config: ClientConfig
}

function AuthErrorPage({ config }: AuthErrorPageProps) {
  const t = useTranslation()
  const navigate = useNavigate()

  const signInAgain = () => {
    clearLocalData()
    authClient.signOut().catch(console.log)
    void navigate({ to: "/auth/signin" })
  }

  const goHome = () => {
    clearLocalData()
    authClient.signOut().catch(console.log)
    void navigate({ to: "/" })
  }

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center">
      <div className="flex max-w-lg flex-col gap-4 rounded border border-stone-600 border-solid bg-stone-800 p-8">
        <img
          src="/logo.png"
          alt="BlueVoid ERP"
          className="object-scale-down"
        />
        {/* The card paints dark stone under BOTH themes (verbatim legacy);
            every text node on it carries its own light color so it stays
            readable when the light palette makes the inherited foreground
            dark — the PC3 sign-in fix, extended to the paragraphs (TODO
            PC4). Element-level, not card-level: PC3's record on why. */}
        <h3 className="text-center text-stone-100">
          {config.organizationName}
        </h3>
        <p className="text-stone-100">{t.sign_in_error}</p>
        <Button size="xl" onClick={signInAgain}>
          {t.sign_in}
        </Button>
        <Button size="xl" onClick={goHome}>
          {t.home}
        </Button>
      </div>
    </div>
  )
}

export default AuthErrorPage
