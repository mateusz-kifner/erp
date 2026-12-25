import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

import {
  buildGoogleConsentUrl,
  generateOAuthState,
  GOOGLE_OAUTH_SETTINGS_PATH,
  GOOGLE_OAUTH_STATE_TTL_SECONDS,
  isGoogleOAuthEnabled,
  stateCookieHeader,
} from "@bluevoid/email"
import { env } from "@/server/env"
import { getSessionFromHeaders } from "@/server/session"

/**
 * `/api/email/google/start` — step 6.4 S11 (plan §5.3 step 1, §5.1 gate
 * 2): kicks off the Google consent flow. Builds the consent URL (§5.2
 * scopes, access_type=offline, prompt=consent), stores a random `state`
 * in a short-lived httpOnly SameSite=Lax cookie (CSRF — Lax so the
 * cookie survives Google's cross-site redirect back to the callback)
 * and 302s to Google.
 *
 * Gates (recorded):
 * - flag off (EMAIL_GOOGLE_OAUTH + client vars incomplete) => 302 to the
 *   settings page with `?google_oauth=disabled` — the route never
 *   reaches Google (§5.1 gate 2; the settings BUTTON gate is S15's, fed
 *   by getClientConfig().googleOAuthEnabled).
 * - no session => 401 JSON (the /api/upload route precedent).
 * - the redirect URI base is BETTER_AUTH_URL (the public base §5.3
 *   names) falling back to the request origin (direct-port dev).
 *
 * NEVER LIVE-TESTED (§5.5 — the operator's ban-risk bar): the operator
 * performs the one manual Google-console consent (§5.5 / the stage
 * report); no test in this repo hits accounts.google.com.
 */
export const Route = createFileRoute("/api/email/google/start")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        // §5.1 gate 2: flag off => redirect with an error, never Google.
        if (!isGoogleOAuthEnabled()) {
          return redirectToSettings(request, "disabled")
        }

        const session = await getSessionFromHeaders(request.headers)
        if (!session?.user) {
          return Response.json(
            {
              status: "error",
              statusCode: 401,
              message: "UnauthorizedError: Unauthenticated",
            },
            { status: 401 },
          )
        }

        const state = generateOAuthState()
        const redirectUri = `${googleOAuthBase(request)}/api/email/google/callback`
        return new Response(null, {
          status: 302,
          headers: {
            Location: buildGoogleConsentUrl({ redirectUri, state }),
            "Set-Cookie": stateCookieHeader(state, {
              secure: googleOAuthBase(request).startsWith("https:"),
              maxAgeSeconds: GOOGLE_OAUTH_STATE_TTL_SECONDS,
            }),
          },
        })
      },
    },
  },
})

/** The public base for the redirect URI (§5.3: BETTER_AUTH_URL). */
function googleOAuthBase(request: Request): string {
  return env.BETTER_AUTH_URL ?? new URL(request.url).origin
}

function redirectToSettings(request: Request, reason: string): Response {
  return Response.redirect(
    new URL(
      `${GOOGLE_OAUTH_SETTINGS_PATH}?google_oauth=${reason}`,
      googleOAuthBase(request),
    ).toString(),
    302,
  )
}