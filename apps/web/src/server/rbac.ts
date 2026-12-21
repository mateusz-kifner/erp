import { createServerFn } from "@tanstack/react-start"
import { getRequestHeaders } from "@tanstack/react-start/server"

import { getSessionFromHeaders } from "@/server/session"

/**
 * Page-level role gating — the ported counterpart of the legacy
 * `createRedirectByRole` (src/utils/redirectByRole.ts), which ran as a
 * Next.js `getServerSideProps` factory. The legacy role power map is
 * carried over verbatim.
 *
 * TanStack Start routes call `requireEmployee()` from `beforeLoad` and
 * throw `redirect({ href })` on a failed check — the same destinations
 * the legacy factory produced:
 * - no session      → `/auth/signin-redirect` (that page is NOT ported
 *                     yet, so it 404s until a later step 2 stage)
 * - insufficient    → `/` (legacy's default destination)
 *
 * The check runs as a server function so it works both during SSR and
 * client-side navigations (route middleware marked `.server` does not
 * re-run on client navigations).
 */
const rolePower: Record<string, number> = {
  unauthorized: 1,
  normal: 2,
  employee: 3,
  manager: 10,
  admin: 1000,
}

export type RoleGateResult = { ok: true } | { ok: false; redirectTo: string }

// NOTE (stage C): the gates are written as explicit top-level
// `createServerFn().handler()` calls — NOT a shared factory. TanStack
// Start's import-protection plugin statically recognizes the
// `createServerFn(...).handler(...)` shape and keeps the handler body
// (the `@tanstack/react-start/server` imports) out of the client bundle;
// wrapping it in a helper function defeats that analysis and fails the
// build with "[import-protection] Import denied in client environment".
export const requireEmployee = createServerFn({ method: "GET" }).handler(
  async (): Promise<RoleGateResult> => {
    const session = await getSessionFromHeaders(getRequestHeaders())
    if (!session?.user) {
      return { ok: false, redirectTo: "/auth/signin-redirect" }
    }
    // The role rides the session as a Better Auth user additional field
    // (inferred `string`, same inference the tRPC role middleware relies
    // on — see packages/trpc/src/trpc.ts).
    const role = session.user.role
    const power =
      rolePower[role ?? "unauthorized"] ?? rolePower.unauthorized ?? 1
    if (power < (rolePower.employee ?? 3)) {
      return { ok: false, redirectTo: "/" }
    }
    return { ok: true }
  },
)

// Legacy `createRedirectByRole("manager")` — the global-properties pages'
// gate (stage C addition; the ported pages needed a manager threshold).
export const requireManager = createServerFn({ method: "GET" }).handler(
  async (): Promise<RoleGateResult> => {
    const session = await getSessionFromHeaders(getRequestHeaders())
    if (!session?.user) {
      return { ok: false, redirectTo: "/auth/signin-redirect" }
    }
    const role = session.user.role
    const power =
      rolePower[role ?? "unauthorized"] ?? rolePower.unauthorized ?? 1
    if (power < (rolePower.manager ?? 10)) {
      return { ok: false, redirectTo: "/" }
    }
    return { ok: true }
  },
)

