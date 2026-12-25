import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"

import {
  buildDemoLoginOptions,
  ensureDemoAdminUser,
  type DemoLogin,
} from "@bluevoid/db/seed"

import { env } from "@/server/env"
import { getSessionFromHeaders } from "@/server/session"

/**
 * Server-side configuration the auth pages need, exposed to the client
 * through a server function (stage F).
 *
 * Why a serverFn and not a direct `env` import: the legacy pages read
 * the t3-env module inside `getServerSideProps` / the component body;
 * the new app's auth pages are isomorphic and `src/server/env.ts` is a
 * server-only module (import-protection keeps it out of the client
 * bundle). This is also the replacement for the legacy
 * `getProviders()` listProviders round-trip: Better Auth has no HTTP
 * endpoint listing configured providers, so the signin page renders
 * from these booleans instead (recorded decision, stage F).
 *
 * Same top-level `createServerFn().handler()` shape as src/server/rbac.ts
 * (the import-protection analysis requirement recorded there).
 */
export type ClientConfig = {
  demo: boolean
  organizationName: string
  discordEnabled: boolean
  emailEnabled: boolean
  /**
   * Step 6.4 S11 (plan §5.1): true only when EMAIL_GOOGLE_OAUTH is on
   * AND both GOOGLE_CLIENT_ID/SECRET are present — the settings page
   * (S15) renders the Google Connect button from this flag; with it
   * false the button never appears (gate 1 of the three §5.1 gates;
   * the callback route and the oauth procedures carry gates 2 and 3).
   */
  googleOAuthEnabled: boolean
}

export const getClientConfig = createServerFn({ method: "GET" }).handler(
  async (): Promise<ClientConfig> => ({
    demo: env.DEMO,
    organizationName: env.ORGANIZATION_NAME,
    // Same wiring checks as src/server/auth.ts uses to mount the
    // providers — the page must not offer a button the server
    // would reject.
    discordEnabled: Boolean(
      env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET,
    ),
    emailEnabled: Boolean(
      env.EMAIL_SERVER_HOST &&
        env.EMAIL_SERVER_PORT &&
        env.EMAIL_SERVER_USER &&
        env.EMAIL_SERVER_PASSWORD &&
        env.EMAIL_FROM,
    ),
    // §5.1: "true only when flag and both client vars are present" —
    // the same semantics the feature-side isGoogleOAuthEnabled() gate
    // mirrors from process.env (the root router's XOAUTH2 provider
    // registration uses that one).
    googleOAuthEnabled:
      env.GOOGLE_OAUTH && Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  }),
)

/**
 * The demo sign-in page's per-role login options (TODO error fixing 3).
 *
 * Empty when DEMO is off (the page renders no demo branch anyway). Otherwise
 * the static non-admin logins (employee, manager) plus an admin entry ONLY
 * when DEMO_ADMIN names an address — and the admin account with that email
 * is provisioned here (idempotently) so it exists before the page offers the
 * button. If provisioning fails the admin option is withheld rather than
 * offered broken (the sign-in would fail at the role gate), and the error is
 * logged loudly.
 *
 * A GET server function with an idempotent upsert side effect: deliberate —
 * this is the demo page's point-of-use, so the admin account is guaranteed
 * the moment the page loads (no race with the boot-time ensure). The write
 * is a no-op unless DEMO is on and DEMO_ADMIN is set.
 */
export const getDemoLoginOptions = createServerFn({ method: "GET" }).handler(
  async (): Promise<DemoLogin[]> => {
    if (!env.DEMO) return []
    let adminEmail = env.DEMO_ADMIN?.trim() || null
    if (adminEmail) {
      try {
        await ensureDemoAdminUser(adminEmail)
      } catch (error) {
        console.error(
          "[demo] ensureDemoAdminUser failed — withholding the admin demo login:",
          error,
        )
        adminEmail = null
      }
    }
    return buildDemoLoginOptions(adminEmail)
  },
)

/**
 * The signin page's `beforeLoad` gate — the ported counterpart of the
 * legacy `getServerSideProps` session check ("if the user is already
 * logged in, redirect to /"). The redirect destination is always `/`
 * (legacy's signin handler did not carry a callbackURL; recorded as a
 * faithful quirk).
 *
 * Same import-protection shape as src/server/rbac.ts (NOTE there).
 */
export type SignedOutGateResult = { ok: true } | { ok: false; redirectTo: string }

export const requireSignedOut = createServerFn({ method: "GET" }).handler(
  async (): Promise<SignedOutGateResult> => {
    const session = await getSessionFromHeaders(getRequestHeaders())
    if (session?.user) {
      return { ok: false, redirectTo: "/" }
    }
    return { ok: true }
  },
)

/**
 * The request Host header, for the verify-request page's host display
 * (legacy `getServerSideProps` read `context.req.headers.host` — the
 * raw `host` header, so this reads it directly rather than via the
 * built-in `getRequestHost()` helper, which would substitute
 * "localhost" when the header is absent).
 *
 * `getRequestHeaders()` is typed non-null (a server-function handler
 * always runs with request context), so the optional chain the lint
 * rule would otherwise require is unnecessary; `Headers.get` returns
 * `string | null`, kept verbatim as the contract.
 */
export const getHost = createServerFn({ method: "GET" }).handler(
  async (): Promise<string | null> => {
    const headers = getRequestHeaders()
    return headers.get("host") ?? null
  },
)
