// Ported from the legacy `src/pages/auth/signin.tsx` (NextAuth sign-in
// page) — stage F.
//
// Port decisions (recorded):
//
// - NextAuth -> Better Auth client (src/lib/auth-client.ts):
//   - the DEMO branch's `signIn("email", { email })` becomes
//     `authClient.signIn.magicLink({ email, callbackUrl })` followed by
//     the stage-6.2 one-click verify navigation (see below).
//   - Stage 6.2 (demo mode, no SMTP): after the magic-link request the
//     demo branch navigates STRAIGHT to the fixed-token verify URL
//     (lib/demo-auth.ts) — a full-page navigation from the click handler.
//     The legacy demo redirect was server-side (getServerSideProps) and
//     equally invisible; the stage-F port routed through
//     /auth/verify-request's client-side effect instead, which DOUBLE-FIRED
//     the single-use verify endpoint in dev (the second fire answered
//     INVALID_TOKEN and its error redirect won over the first, successful
//     one — observed and recorded in the stage report). The email-wait
//     page is skipped because demo mode sends no email at all.
//   - the DEMO branch's fixed-token collision workaround (legacy purged
//     all tokens via `admin.purgeAuthTokens` when it arrived with
//     ?error=EmailSignin — a render-time effect) becomes an INLINE
//     retry: on a failed magic-link request, purge + retry once (the
//     legacy effect only existed because the NextAuth form navigation
//     could not carry the retry; recorded).
//   - the non-demo Discord `<form action={provider.signinUrl}>` POST
//     becomes `authClient.signIn.social({ provider: "discord",
//     callbackUrl })` — the better-auth client's redirect plugin follows
//     the server's authorize URL (the legacy form carried a CSRF token;
//     Better Auth uses a state cookie instead, so no hidden inputs).
//   - the non-demo Email `<form action={provider.signinUrl}>` becomes
//     the same `signIn.magicLink` call as the demo branch.
// - The legacy generic `getProviders()` loop became two explicit
//   booleans from getClientConfig (config.discordEnabled /
//   config.emailEnabled) — Better Auth has no provider-listing endpoint
//   (recorded on src/server/config.ts). The legacy per-provider CSRF
//   hidden inputs and the `credentials` provider type have no Better
//   Auth counterpart and are dropped with the loop.
// - The provider logo CDN (`https://authjs.dev/img/providers/...`) is
//   kept verbatim — still serving (verified 2026-12-22).
// - The `SignInErrorTypes` map and the ?error= banner are verbatim
//   (the strings are English in legacy too — no i18n there).
// - DEVIATION: the demo branch now renders the error banner as well
//   (legacy's demo branch had no error UI — a failed demo sign-in was
//   silent; the banner feeds the retry-failure message).
import { useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { useTranslation } from "@bluevoid/i18n"

import type { DemoLogin } from "@bluevoid/db/seed"

import Button from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import { authClient } from "@/lib/auth-client"
import { DEMO_MAGIC_LINK_VERIFY_URL } from "@/lib/demo-auth"
import { trpc } from "@/lib/trpc"
import type { ClientConfig } from "@/server/config"

/**
 * The following errors are passed as error query parameters to the default or overridden sign-in page.
 *
 * [Documentation](https://next-auth.js.org/configuration/pages#sign-in-page) */

// app will crash in DEMO mode if two people wants to signin at the same time

export type SignInErrorTypes =
  | "Signin"
  | "OAuthSignin"
  | "OAuthCallback"
  | "OAuthCreateAccount"
  | "EmailCreateAccount"
  | "Callback"
  | "OAuthAccountNotLinked"
  | "EmailSignin"
  | "CredentialsSignin"
  | "SessionRequired"
  | "default"

const SIGN_IN_ERROR_MESSAGES: Record<SignInErrorTypes, string> = {
  Signin: "Try signing in with a different account.",
  OAuthSignin: "Try signing in with a different account.",
  OAuthCallback: "Try signing in with a different account.",
  OAuthCreateAccount: "Try signing in with a different account.",
  EmailCreateAccount: "Try signing in with a different account.",
  Callback: "Try signing in with a different account.",
  OAuthAccountNotLinked:
    "To confirm your identity, sign in with the same account you used originally.",
  EmailSignin: "The e-mail could not be sent.",
  CredentialsSignin:
    "Sign in failed. Check the details you provided are correct.",
  SessionRequired: "Please sign in to access this page.",
  default: "Unable to sign in.",
}

const logos = "https://authjs.dev/img/providers"

interface SigninPageProps {
  config: ClientConfig
  /** Per-role demo logins offered by the DEMO branch (TODO error fixing 3).
   * Empty when DEMO is off. The route loader fetches these from
   * getDemoLoginOptions (server), which also provisions the DEMO_ADMIN
   * account when that env is set. */
  demoLogins: DemoLogin[]
  /** The raw `?error=` query value (legacy cast it to SignInErrorTypes;
   * unknown values fall back to the `default` message below). */
  error: string | null
  callbackUrl: string | null
  email: string | null
}

function SigninPage({
  config,
  demoLogins,
  error,
  callbackUrl,
  email,
}: SigninPageProps) {
  const t = useTranslation()
  const navigate = useNavigate()
  // The mapped ?error= banner (legacy: `errors[errorType] ?? errors.default`).
  const errorBanner = error
    ? (SIGN_IN_ERROR_MESSAGES[error as SignInErrorTypes] ??
      SIGN_IN_ERROR_MESSAGES.default)
    : null
  // Client-side failure message (the legacy demo flow had none — recorded).
  const [signInError, setSignInError] = useState<string | null>(null)
  // The DEMO fixed-token collision workaround (admin.purgeAuthTokens).
  // Destructured at the top level — a hook cannot be called inside the
  // async handler below.
  const { mutateAsync: purgeAuthTokens } =
    trpc.admin.purgeAuthTokens.useMutation()

  const requestMagicLink = (email: string) =>
    authClient.signIn.magicLink({
      email,
      callbackURL: callbackUrl ?? "/",
      // better-auth embeds this in the verify URL it would mail, and on a
      // failed verify (invalid/expired token) redirects there with
      // ?error=<code> instead of to callbackURL — so the failure surfaces
      // on this page's ?error= banner rather than on whatever callbackURL
      // points at (TODO PC3; the demo verify URL carries it too, see
      // lib/demo-auth.ts).
      errorCallbackURL: "/auth/signin",
    })

  const demoSignIn = async (loginEmail: string) => {
    setSignInError(null)
    try {
      await requestMagicLink(loginEmail)
      // One-click completion: full-page navigation to the fixed-token
      // verify (session cookie + 302 to "/") — from the click handler,
      // never from an effect (the record above). The verify URL is
      // email-agnostic: the requested address rides in the verification
      // value, so the same fixed-token URL signs in whichever demo login
      // was just requested (TODO error fixing 3).
      window.location.href = DEMO_MAGIC_LINK_VERIFY_URL
    } catch {
      // Legacy workaround for the fixed "testuser" demo token (two
      // people signing in at once used to crash the app): purge every
      // stored magic-link token and retry ONCE.
      try {
        await purgeAuthTokens()
        await requestMagicLink(loginEmail)
        window.location.href = DEMO_MAGIC_LINK_VERIFY_URL
      } catch {
        setSignInError(SIGN_IN_ERROR_MESSAGES.EmailSignin)
      }
    }
  }

  const emailFormSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.target as typeof e.target & { email: HTMLInputElement }
    setSignInError(null)
    try {
      await requestMagicLink(form.email.value)
      await navigate({ to: "/auth/verify-request" })
    } catch {
      setSignInError(SIGN_IN_ERROR_MESSAGES.EmailSignin)
    }
  }

  const banner = errorBanner ?? signInError

  if (config.demo) {
    return (
      <div className="flex h-screen w-full flex-col items-center justify-center">
        <div className="flex max-w-lg flex-col gap-4 rounded border border-stone-600 border-solid bg-stone-800 p-8">
          <img
            src="/logo.png"
            alt="BlueVoid ERP"
            className="object-scale-down"
          />
          {/* The card paints dark stone under BOTH themes (verbatim
              legacy); the heading carries its own light text so it stays
              readable when the light palette makes the inherited
              foreground dark (TODO PC3). */}
          <h3 className="text-center text-stone-100">
            {t.sign_in} {t.to} {config.organizationName}
          </h3>
          {banner && (
            <div className="text-red-500 italic">
              <p>{banner}</p>
            </div>
          )}
          {/* One login per role (TODO error fixing 3). The "normal" role is
              absent by design — the role gate denies it a session (waitlist),
              so it could never log in. "admin" appears only when DEMO_ADMIN
              is set (the server withholds it otherwise / on a provisioning
              failure). Each button reuses the same fixed-token magic-link
              flow, parameterized by the login's email. */}
          {demoLogins.map((login) => (
            <Button
              key={login.email}
              type="submit"
              className="flex-grow py-4 text-lg"
              size="lg"
              onClick={() => void demoSignIn(login.email)}
            >
              <span className="flex-grow">{login.name}</span>
            </Button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center">
      {/* TODO PC4: the fixed 30rem card overflows a phone viewport
          (measured: 480px card in a 375px window clipped its sides);
          max-w-full keeps the desktop size and lets narrow screens
          shrink the card — the exact VerifyRequestPage PC4 fix. The
          non-demo branch is unreachable in the DEMO=true deployment
          (recorded), but the card is one class away from correct. */}
      <div className="flex w-[30rem] max-w-full flex-col gap-4 rounded border border-stone-600 border-solid bg-stone-800 p-8">
        <img
          src="/logo.png"
          alt="BlueVoid ERP"
          className="object-scale-down"
        />
        {/* dark card under both themes: explicit light text (TODO PC3) */}
        <h3 className="text-center text-stone-100">
          {t.sign_in} {t.to} {config.organizationName}
        </h3>
        {banner && (
          <div className="text-red-500 italic">
            <p>{banner}</p>
          </div>
        )}
        {config.discordEnabled && (
          <div className="">
            <Button
              className="flex w-full justify-center gap-2 py-8 text-lg"
              size="lg"
              onClick={() =>
                void authClient.signIn.social({
                  provider: "discord",
                  callbackURL: callbackUrl ?? "/",
                })
              }
            >
              <img
                loading="lazy"
                height="24"
                width="24"
                src={`${logos}/discord-dark.svg`}
                alt=""
              />
              <span className="flex-grow">
                {t.sign_in} {t.with} Discord
              </span>
            </Button>
          </div>
        )}
        {config.discordEnabled && config.emailEnabled && (
          <hr className="mx-auto mt-4 mb-8 block overflow-visible border-t border-t-solid border-t-stone-500 border-r-none border-b-none border-l-none" />
        )}
        {config.emailEnabled && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => void emailFormSubmit(e)}
          >
            <Input
              id="input-email-for-email-provider"
              autoFocus
              type="email"
              name="email"
              defaultValue={email ?? undefined}
              placeholder="Email"
              required
            />
            <Button
              id="submitButton"
              type="submit"
              className="flex-grow py-8 text-lg"
              size="lg"
            >
              {t.sign_in} {t.with} Email
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}

export default SigninPage
