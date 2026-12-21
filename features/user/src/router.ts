// Ported from the legacy app (src/server/api/session/router.ts).
//
// Home decision (recorded, stage B): the legacy session router owns no
// tables of its own — it reads the `user` table — so it lives here, in
// the feature package that owns that schema, instead of a schema-less
// features/session package. It mounts under the legacy `session` name in
// the app's root router. The TASK page's `session.me` call (the legacy
// "my tasks" list) depends on it; the `me` procedure is also the
// reference shape the later user/settings stages build on.
//
// Deviations: lazy getDb() instead of the import-time `db` (the same
// recorded deviation as every ported service/router here).
import { TRPCError } from "@trpc/server";
import {
  employeeProcedure,
  publicProcedure,
  router,
} from "@bluevoid/trpc";
import { getDb } from "@bluevoid/db";
import { users } from "./schema";
import { eq } from "drizzle-orm";

export const sessionRouter = router({
  status: publicProcedure.query(({ ctx }) => {
    if (ctx.session?.user) {
      return {
        user: ctx.session.user,
      };
    }
    return {
      user: null,
    };
  }),
  me: employeeProcedure.query(async ({ ctx }) => {
    const db = getDb();
    const result = await db.query.users.findFirst({
      where: eq(users.id, ctx.session.user.id),
      with: {
        emailCredentials: { with: { emailCredentials: true } },
        orders: { with: { orders: true } },
      },
    });
    if (!result)
      throw new TRPCError({
        code: "FORBIDDEN",
        message: "FORBIDDEN: user not found",
      });

    const { emailCredentials, orders, ...simpleUser } = result;

    return {
      ...simpleUser,
      emailCredentials: emailCredentials.map((v) => v.emailCredentials),
      orders: orders.map((v) => v.orders),
    };
  }),
});