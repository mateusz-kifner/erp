import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

import {
  classifyGoogleCallbackError,
  completeGoogleConnect,
  GOOGLE_OAUTH_SETTINGS_PATH,
  GOOGLE_OAUTH_STATE_COOKIE,
  isGoogleOAuthEnabled,
  parseCookieValue,
  stateCookieHeader,
} from "@bluevoid/email"
import { env } from "@/server/env"
import { getSessionFromHeaders } from "@/server/session"

/**
 * `/api/email/google/callback` — step 6.4 S11 (plan §5.3 step 2): the
 * consent redirect target. Verifies the CSRF state cookie (inside
 * completeGoogleConnect), exchanges the code (stubbed in every test,
 * NEVER live — §5.5), upserts the credential (§3.4: auth_type='oauth2',
 * the Gmail IMAP/SMTP hosts, user=<email from id_token>) and stores the
 * encrypted token pair (§5.4), clears the state cookie and 302s to the
 * settings page — `?google_oauth=connected` on success (the toast
 * rendering is S15's).
 *
 * Gates: flag off => 302 `?google_oauth=disabled` before anything else
 * (§5.1 gate 2); Google's pre-code `error` param (e.g. access_denied)
 * => 302 with the classified reason; no session => 401 JSON (the
 * /api/upload precedent — the short state-cookie TTL cleans up there).
 * The state cookie is cleared on every REDIRECT past the flag gate.
 *
 * NEVER LIVE-TESTED (§5.5): the token exchange behind completeGoogleConnect
 * is exercised only against stubbed fetch responses.
 */
export const Route = createFileRoute("/api/email/google/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        // §5.1 gate 2: flag off => redirect with an error, never Google.
        if (!isGoogleOAuthEnabled()) {
          return redirectToSettings(request, "disabled")
        }

        const url = new URL(request.url)
        const googleError = url.searchParams.get("error")
        const code = url.searchParams.get("code")
        const state = url.searchParams.get("state")
        const stateCookie = parseCookieValue(
          request.headers.get("cookie"),
          GOOGLE_OAUTH_STATE_COOKIE,
        )
        // The clearing header for every redirect past the flag gate
        // (§5.3 step 2); the 401 JSON path lets the TTL clean up.
        const clearCookie = stateCookieHeader(null, {
          secure: googleOAuthBase(request).startsWith("https:"),
          maxAgeSeconds: 0,
        })

        // Google signalled an error before issuing a code (the user
        // denied consent, or the request was rejected).
        if (googleError) {
          return redirectWithCookie(
            request,
            `?google_oauth=${classifyGoogleCallbackError(googleError)}`,
            clearCookie,
          )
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

        try {
          const result = await completeGoogleConnect({
            code,
            state,
            stateCookie,
            userId: session.user.id,
            redirectUri: `${googleOAuthBase(request)}/api/email/google/callback`,
          })
          return redirectWithCookie(
            request,
            result.ok
              ? "?google_oauth=connected"
              : `?google_oauth=${result.reason}`,
            clearCookie,
          )
        } catch (error) {
          // Unexpected (DB down, ...) — loud in the server log, generic
          // to the browser (no internal details in the redirect).
          console.error(
            "[email-oauth] Google connect callback failed:",
            error,
          )
          return redirectWithCookie(request, "?google_oauth=error", clearCookie)
        }
      },
    },
  },
})

/** The public base for the redirect URI (§5.3: BETTER_AUTH_URL). */
function googleOAuthBase(request: Request): string {
  return env.BETTER_AUTH_URL ?? new URL(request.url).origin
}

function redirectToSettings(request: Request, reason: string): Response {
  return redirectWithCookie(request, `?google_oauth=${reason}`, undefined)
}

/**
 * The 302 to the settings page. Built manually (NOT Response.redirect —
 * verified: it drops init headers) so the state-cookie clearing rides
 * along. `setCookie === undefined` => no cookie header.
 */
function redirectWithCookie(
  request: Request,
  query: string,
  setCookie: string | undefined,
): Response {
  const headers: Record<string, string> = {
    Location: new URL(
      `${GOOGLE_OAUTH_SETTINGS_PATH}${query}`,
      googleOAuthBase(request),
    ).toString(),
  }
  if (setCookie !== undefined) headers["Set-Cookie"] = setCookie
  return new Response(null, { status: 302, headers })
}