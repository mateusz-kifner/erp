import { publicProcedure, router } from "@/server/trpc"

/**
 * Root router aggregation point.
 *
 * Feature packages (features/<feature>) own their routers and expose
 * them from their package index; this file is the single place where
 * they get mounted, mirroring the legacy `src/server/api/root.ts`.
 *
 * `ping` is the step-2 wiring proof: a trivial public procedure that
 * needs no database, auth or input.
 */
export const appRouter = router({
  ping: publicProcedure.query(() => ({
    ok: true as const,
    now: new Date().toISOString(),
  })),
  // Feature routers mount here, e.g.:
  // product: productRouter,
})

export type AppRouter = typeof appRouter
