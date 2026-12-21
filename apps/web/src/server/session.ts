import { getAuth } from "@/server/auth"

/**
 * Session primitives for the app's server side, the Better Auth
 * counterpart of the legacy `getServerAuthSession` wrapper
 * (src/server/auth/index.ts).
 *
 * Reads the session from request headers via `auth.api.getSession` —
 * works inside TanStack Start server routes and server functions
 * (headers are present during SSR and server calls, not on client-side
 * navigations; the client side uses the auth client in ./lib/auth-client).
 *
 * Fail-closed contract for the tRPC context: when Better Auth is not
 * configured (missing env — the lazy `getAuth()` throws), the session is
 * reported as absent and a warning is logged once, so public surfaces
 * keep working while every protected procedure denies. Runtime errors
 * from a CONFIGURED auth (e.g. the database being down) are NOT swallowed
 * — they surface as request errors, like legacy.
 */

let warnedUnconfigured = false

export async function getSessionFromHeaders(headers: Headers) {
  let auth: ReturnType<typeof getAuth>
  try {
    auth = getAuth()
  } catch (error) {
    if (!warnedUnconfigured) {
      warnedUnconfigured = true
      console.warn(
        "[auth] Better Auth is not configured (missing env?) — requests will be treated as unauthenticated. Set BETTER_AUTH_SECRET, BETTER_AUTH_URL and DATABASE_URL.",
        error
      )
    }
    return null
  }
  return auth.api.getSession({ headers })
}

export type AuthSession = NonNullable<
  Awaited<ReturnType<typeof getSessionFromHeaders>>
>
