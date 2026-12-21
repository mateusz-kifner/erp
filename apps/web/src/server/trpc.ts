import { initTRPC } from "@trpc/server"
import superjson from "superjson"

/**
 * tRPC v11 initialization for the new app (TanStack Start).
 *
 * Ported from the legacy `src/server/api/trpc.ts` with these decisions:
 *
 * - superjson transformer kept, same as legacy (Date/Map-safe wire
 *   format for the routers that will be ported over).
 * - No custom errorFormatter: tRPC v11 already surfaces Zod validation
 *   issues in the error payload; legacy's zodError flattening used the
 *   Zod 3 API and is not carried over.
 * - Context is empty for now. The legacy context held the
 *   next-auth session; the Better Auth session lands here in the auth
 *   stage, together with the protected procedures (legacy had
 *   employee/manager/admin middleware).
 */
export const t = initTRPC.create({
  transformer: superjson,
})

export const router = t.router
export const publicProcedure = t.procedure
