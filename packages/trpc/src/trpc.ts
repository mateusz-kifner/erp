import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { eq } from "drizzle-orm";

import { getDb, users } from "@bluevoid/db";
import type { UserRole } from "@bluevoid/db";

import type { TrpcContext } from "./context";

/**
 * tRPC v11 initialization shared by the app and every feature router.
 *
 * Ported from the legacy `src/server/api/trpc.ts` (via the step-2
 * foundations copy in apps/web/src/server/trpc.ts) with these decisions:
 *
 * - superjson transformer kept, same as legacy (Date/Map-safe wire
 *   format for the routers that will be ported over).
 * - No custom errorFormatter: tRPC v11 already surfaces Zod validation
 *   issues in the error payload; legacy's zodError flattening used the
 *   Zod 3 API and is not carried over.
 * - The context carries the app's Better Auth session structurally
 *   (./context.ts): apps/web provides the concrete session, feature
 *   packages only see `TrpcContext`. See apps/web/src/server/session.ts
 *   for the fail-closed contract when auth env is missing.
 * - The role middleware is a faithful port of the legacy
 *   normal/employee/manager/admin procedures, including their messages
 *   and the admin middleware's database re-check (a stale session must
 *   not keep admin powers after a demotion).
 * - Lives in a workspace package (not apps/web) so feature routers can
 *   build on the SAME initTRPC instance the root router mounts them
 *   into — one instance, structural context, no app dependency.
 */

export type Context = TrpcContext;

const t = initTRPC.context<Context>().create({
  transformer: superjson,
  // Step 4 stage B (docs/step4-ws-design.md §6.1): SSE subscriptions
  // over the existing /api/trpc HTTP endpoint. The fetch adapter reads
  // the SSE options from THIS root config (verified against the pinned
  // @trpc/server 11.37.2 dist: resolveResponse takes `sse` from the
  // router root config). Explicit rather than default-reliant because
  // tRPC's docs/error wording still labels SSE subscriptions
  // "experimental" (design §3 recorded risk) — `enabled` defaults to
  // true in 11.37.2, and setting it here means a future default change
  // cannot silently disable the feature. The ping comment frames keep
  // proxies/browsers from idle-timing-out the stream (design §4:
  // server-side heartbeat every 25s; EventSource ignores them
  // semantically). This is the only change the shared package needs —
  // subscriptions chain onto the existing procedure builders below.
  sse: {
    enabled: true,
    ping: { enabled: true, intervalMs: 25_000 },
  },
});

export const router = t.router;
export const middleware = t.middleware;

/**
 * Public (unauthenticated) procedure.
 *
 * This is the base piece you use to build new queries and mutations on your
 * tRPC API. It does not guarantee that a user querying is authorized, but you
 * can still access user session data if they are logged in.
 */
export const publicProcedure = t.procedure;

const requireSession = middleware(async ({ ctx, next }) => {
  if (!ctx.session?.user) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "User not authenticated",
    });
  }
  return next({
    ctx: {
      // infers the `session` as non-nullable
      session: { ...ctx.session, user: ctx.session.user },
    },
  });
});

const requireRole = (allowed: UserRole[], roleLabel: string) =>
  middleware(async ({ ctx, next }) => {
    if (!ctx.session?.user) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "User not authenticated",
      });
    }

    // The session's role comes from Better Auth's additional-field
    // inference (`string`); the database column is the role enum.
    const role = ctx.session.user.role as UserRole | undefined;

    if (!role || !allowed.includes(role)) {
      throw new TRPCError({
        code: "FORBIDDEN",
        message: `User doesn't have permissions to access resource of ${roleLabel} role`,
      });
    }

    return next({
      ctx: {
        session: { ...ctx.session, user: ctx.session.user },
      },
    });
  });

const requireAdmin = middleware(async ({ ctx, next }) => {
  if (!ctx.session?.user) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "User not authenticated",
    });
  }

  if (ctx.session.user.role !== "admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "User doesn't have permissions to access resource of Admin role",
    });
  }

  // Legacy defence: the database is the source of truth — a session that
  // still claims admin after a demotion must not keep admin powers.
  const db = getDb();
  const user = await db
    .select()
    .from(users)
    .where(eq(users.id, ctx.session.user.id));
  if (user[0] === undefined || user[0].role !== "admin") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "CRITICAL ERROR: User doesn't have permissions to access resource of Admin role but session.role is set to admin",
    });
  }

  return next({
    ctx: {
      session: { ...ctx.session, user: ctx.session.user },
    },
  });
});

export const normalProcedure = t.procedure.use(requireSession);
export const employeeProcedure = t.procedure.use(
  requireRole(["employee", "manager", "admin"], "Employee"),
);
export const managerProcedure = t.procedure.use(
  requireRole(["manager", "admin"], "Manager"),
);
export const adminProcedure = t.procedure.use(requireAdmin);