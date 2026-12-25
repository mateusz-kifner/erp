import { startDemoMaintenance } from "@bluevoid/db/demo-reseed"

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
 * keep working while every protected procedure denies.
 *
 * Stage 6.12 (operator request, 2026-12-25) EXTENDS the contract to
 * runtime failures of a CONFIGURED auth — most importantly the database
 * being unreachable: `auth.api.getSession` then throws better-auth's
 * INTERNAL_SERVER_ERROR ("Failed to get session", wrapping the Drizzle
 * ECONNREFUSED), which propagated out of the role-gate server functions,
 * serialized into the router match and white-screened the app through the
 * ErrorBoundary (observed on /erp/order while erp-pg was stopped). The
 * lookup now degrades the SAME way as the unconfigured case — session
 * absent (fail-closed: every gate denies and redirects, every tRPC
 * procedure denies) — with a loud, throttled error log. The earlier
 * "runtime errors surface as request errors, like legacy" decision is
 * superseded: a transient DB outage must not crash the client router.
 * Data-plane queries still fail loudly on their own (tRPC), which is
 * correct — only the session READ degrades.
 *
 * Stage 6.2 demo mode: this is ALSO the app's earliest always-executed
 * server moment (TanStack Start has no startup hook), so it kicks off the
 * demo reseed maintenance loop — fire-and-forget, exactly-once guarded,
 * complete no-op when DEMO is off (see packages/db/src/demo-reseed.ts,
 * decision 1, for the recorded timing tradeoff).
 */

let warnedUnconfigured = false
let lastSessionErrorLog = 0
const SESSION_ERROR_LOG_INTERVAL_MS = 60_000

export async function getSessionFromHeaders(headers: Headers) {
  startDemoMaintenance()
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
  try {
    return await auth.api.getSession({ headers })
  } catch (error) {
    // Stage 6.12: DB (or auth) runtime failure — fail closed to
    // "unauthenticated" instead of crashing every route that gates on a
    // session. Throttled so an outage does not log per request.
    const now = Date.now()
    if (now - lastSessionErrorLog > SESSION_ERROR_LOG_INTERVAL_MS) {
      lastSessionErrorLog = now
      console.error(
        "[auth] Session lookup failed (database unreachable?) — treating requests as unauthenticated until it recovers (fail-closed).",
        error
      )
    }
    return null
  }
}

export type AuthSession = NonNullable<
  Awaited<ReturnType<typeof getSessionFromHeaders>>
>
