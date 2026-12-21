/**
 * tRPC initialization for the new app — a re-export of the shared
 * `@bluevoid/trpc` package.
 *
 * The initTRPC instance, the role middleware (normal/employee/manager/
 * admin) and the generic procedure factories moved into packages/trpc so
 * that feature packages can build routers on the SAME instance the root
 * router mounts them into, without depending on apps/web. This file stays
 * as the app-level import surface (see ./router.ts); the concrete request
 * context — the Better Auth session from ./session.ts — is provided by
 * ./rpc.ts and is structurally assignable to the shared `TrpcContext`.
 */
export {
  router,
  middleware,
  publicProcedure,
  normalProcedure,
  employeeProcedure,
  managerProcedure,
  adminProcedure,
} from "@bluevoid/trpc"
export type { Context, TrpcContext } from "@bluevoid/trpc"
