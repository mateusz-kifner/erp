import { drizzleAdapter } from "@better-auth/drizzle-adapter"
import { betterAuth } from "better-auth"
import { magicLink } from "better-auth/plugins"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { eq } from "drizzle-orm"

import { getDb, accounts, sessions, users, verification } from "@bluevoid/db"
import type { UserRole } from "@bluevoid/db"

import { sendMagicLinkEmail } from "@/server/auth-email"
import { env } from "@/server/env"

/**
 * Better Auth instance for the app, ported from the legacy app's
 * `src/server/auth/index.ts` (NextAuth).
 *
 * Carried over from legacy:
 * - Discord OAuth, wired only when DISCORD_CLIENT_ID/SECRET are set.
 * - Email magic link (legacy EmailProvider), wired only when the whole
 *   EMAIL_SERVER_* + EMAIL_FROM group is set; the nodemailer sender is
 *   the ported legacy template (./auth-email.ts).
 * - Demo mode: legacy's fixed "testuser" token and 30s expiry become
 *   magicLink's `generateToken`/`expiresIn`; non-demo expiry is legacy's
 *   86400s (24h), not the plugin's 5-minute default.
 * - Role gating (see below).
 *
 * Stage 6.2 (demo mode) extension, recorded:
 * - The magicLink plugin is ALSO wired when DEMO is on without the SMTP
 *   group — the passwordless one-click demo sign-in completes through
 *   this plugin's fixed-token verify endpoint
 *   (`/api/auth/magic-link/verify?token=testuser`, the stage-F
 *   VerifyRequestPage demo redirect), so demo mode needs no Discord and
 *   no SMTP. Without SMTP the sender is a no-op that logs; with SMTP the
 *   real nodemailer sender stays (legacy demo deployments had SMTP —
 *   parity). DEMO off → the wiring below is exactly the legacy condition.
 * - `getAuth()` logs a loud warning once when DEMO is on (security
 *   posture: demo sign-in must never reach production unnoticed).
 *
 * Deviations from legacy, recorded decisions:
 *
 * - LAZY INSTANCE: `getAuth()` builds the instance on first use instead
 *   of at import time (the repo's `getDb()` convention), so typecheck,
 *   builds and env-less dev boots never need auth env. Hitting an auth
 *   endpoint while unconfigured fails loudly at that point.
 * - Role gate is applied at SESSION creation for everyone
 *   (`databaseHooks.session.create.before`): a user whose role is
 *   "normal" gets no session, whatever the sign-in method. User rows are
 *   still created for first-time sign-ins (legacy's NextAuth adapter
 *   returned the inserted row, so its `signIn` callback saw
 *   role "normal" and denied exactly these users — a waitlist). The one
 *   legacy artifact NOT carried over: NextAuth invoked its callback with
 *   the raw provider profile for brand-new users (no role field), so a
 *   first-time user slipped through once and was locked out on the next
 *   sign-in. The new gate denies "normal" from the start; the row still
 *   lands for promotion. First admin: promote via SQL until the user
 *   management stage ships (see README).
 * - `user.validateUserInfo` additionally re-checks the role on the
 *   OAuth sign-in/link-account seams so a "normal" user is rejected
 *   before Better Auth touches their account (fail-closed, like legacy's
 *   `signIn` callback).
 * - Role rides the session as a user additional field (fresh DB read on
 *   every getSession — legacy's session callback re-queried the role per
 *   session too). It is `input: false`: sign-in requests can never set
 *   it; role changes go through the user-management router (later stage)
 *   or SQL.
 * - Error page target is "/auth/error" (legacy `pages.error`); the page
 *   itself ports in the auth-page stage.
 * - Session lifetime keeps Better Auth's defaults (7 days, refreshed
 *   daily); legacy's NextAuth defaults were not meaningful here because
 *   legacy ran database sessions with adapter-managed expiry.
 */

let authInstance: ReturnType<typeof createAuth> | undefined
let demoBannerLogged = false

export function getAuth(): ReturnType<typeof createAuth> {
  // Stage 6.2 security posture: DEMO mode is a liability in production —
  // log loudly, once, so nobody runs with it on by accident.
  if (env.DEMO && !demoBannerLogged) {
    demoBannerLogged = true
    console.warn(
      '[auth] DEMO mode is ON — passwordless demo sign-in enabled (fixed magic-link token "testuser", 30s expiry, no SMTP required). Demo deployments only — never in production.',
    )
  }
  authInstance ??= createAuth()
  return authInstance
}

function createAuth() {
  // The full legacy SMTP group — the magicLink plugin's real-sender condition.
  const magicLinkSmtpReady = Boolean(
    env.EMAIL_SERVER_HOST &&
      env.EMAIL_SERVER_PORT &&
      env.EMAIL_SERVER_USER &&
      env.EMAIL_SERVER_PASSWORD &&
      env.EMAIL_FROM,
  )

  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    // Extra trusted origins (BETTER_AUTH_TRUSTED_ORIGINS, comma-separated;
    // wildcard patterns allowed). Additive — better-auth always trusts the
    // BETTER_AUTH_URL origin. Without it, requests from other hosts (LAN IPs,
    // preview hostnames) fail the origin check with 403 "Invalid origin".
    trustedOrigins: env.BETTER_AUTH_TRUSTED_ORIGINS,
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification,
      },
    }),
    socialProviders:
      env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
        ? {
            discord: {
              clientId: env.DISCORD_CLIENT_ID,
              clientSecret: env.DISCORD_CLIENT_SECRET,
            },
          }
        : {},
    onAPIError: {
      // Legacy `pages.error`: browser flows land on /auth/error?error=<code>.
      errorURL: "/auth/error",
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "normal",
          // Never settable through sign-in/sign-up requests.
          input: false,
        },
      },
      validateUserInfo: async ({ user, source }) => {
        // First-time sign-ins are allowed to provision their row (the
        // waitlist); the session gate below keeps them out until an
        // admin promotes them — same end state as legacy.
        if (source.action === "create-user") return
        const role = await getUserRole(String(user.id))
        if (role !== undefined && role !== "normal") return
        return {
          error: "AccessDenied",
          errorDescription:
            "User doesn't have permissions to sign in with role normal",
        }
      },
    },
    databaseHooks: {
      session: {
        create: {
          // The role gate: no session for role "normal", whatever the
          // sign-in method (magic-link verification for existing users
          // never passes through validateUserInfo). Fail-closed when the
          // user row cannot be read.
          before: async (session) => {
            const role = await getUserRole(session.userId)
            return role !== undefined && role !== "normal"
          },
        },
      },
    },
    plugins: [
      // Legacy EmailProvider, conditional on the full SMTP env group —
      // PLUS demo mode (stage 6.2): DEMO on wires the plugin even without
      // SMTP, because the one-click demo sign-in completes through this
      // plugin's fixed-token verify endpoint (no email in the loop).
      ...(magicLinkSmtpReady || env.DEMO
        ? [
            magicLink({
              sendMagicLink: magicLinkSmtpReady
                ? async ({ email, url }) => {
                    await sendMagicLinkEmail({ email, url })
                  }
                : async ({ email }) => {
                    // DEMO without SMTP: nothing is sent. The demo sign-in
                    // flow (stage-F port) requests a magic link for the
                    // seeded demo address, then the VerifyRequestPage demo
                    // redirect verifies the fixed token directly — the
                    // email step is intentionally skipped.
                    console.info(
                      `[auth] DEMO mode: magic link for ${email} not sent (no SMTP configured) — the demo sign-in completes via the fixed-token verify step.`,
                    )
                  },
              // Legacy: maxAge 86400s, or 30s in demo mode.
              expiresIn: env.DEMO ? 30 : 86400,
              // Legacy demo mode: every link carried the fixed token
              // "testuser" (single-user demo deploys only).
              generateToken: env.DEMO ? () => "testuser" : undefined,
            }),
          ]
        : []),
      // Cookie bridging for TanStack Start server functions.
      // Must stay the LAST plugin (better-auth docs).
      tanstackStartCookies(),
    ],
  })
}

/**
 * Role lookup for the gates above — the legacy app re-queried the role
 * from the database on every session callback and admin check instead of
 * trusting the session claim; these gates do the same.
 */
async function getUserRole(userId: string): Promise<UserRole | undefined> {
  const db = getDb()
  const rows = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, userId))
  return rows[0]?.role ?? undefined
}
