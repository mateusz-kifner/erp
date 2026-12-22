// Ported from the legacy app (src/server/api/user/router.ts).
//
// This is the user-management router the ported `/erp/user` pages drive
// — it is ALSO the role-promotion tool the Better Auth stage deferred
// first-admin promotion to ("promote via SQL until the user management
// stage ships"): `update` carries the `role` field behind the legacy
// manager guards (a manager cannot touch admin rows nor assign the
// admin role), so an existing manager/admin can now promote users
// through the UI. The bootstrap chicken-and-egg remains: the FIRST
// manager still needs SQL, because no manager exists to promote them.
//
// Deviations: lazy-`getDb()` service (see ./service.ts), `z.email()`
// instead of the deprecated `z.string().email()` (zod 4, same as the
// ported validator), and the router lives in `user-router.ts` because
// this package's `router.ts` already carries the legacy session router
// (recorded home decision, stage B). The manager role guards compare
// `ctx.session.user.role` (the Better Auth additional field, inferred
// `string`) exactly like legacy compared the NextAuth session role.
import { z } from "zod";
import {
  createProcedureOldSearch,
  createProcedureSimpleSearch,
  employeeProcedure,
  managerProcedure,
  router,
} from "@bluevoid/trpc";
import { TRPCError } from "@trpc/server";
import { users } from "./schema";
import { updateUserZodSchema } from "./validator";
import userService from "./service";

export const userRouter = router({
  getById: employeeProcedure
    .input(z.string())
    .query(async ({ input: id }) => userService.getById(id)),
  create: managerProcedure
    .input(z.object({ name: z.string().optional(), email: z.email() }))
    .mutation(async ({ input: userData }) => userService.create(userData)),
  deleteById: managerProcedure
    .input(z.string())
    .mutation(async ({ input: id, ctx }) => {
      const user = await userService.getById(id);
      const currentUser = ctx.session.user;
      if (currentUser.role === "manager" && user?.role === "admin")
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Cannot delete user with higher role",
        });
      return await userService.deleteById(id);
    }),
  update: managerProcedure
    .input(updateUserZodSchema)
    .mutation(async ({ input: userData, ctx }) => {
      const currentUser = ctx.session.user;
      const currentUserId = currentUser.id;
      const user = await userService.getById(userData.id);
      if (currentUser.role === "manager" && user?.role === "admin")
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Cannot update data of user with higher role",
        });
      if (currentUser.role === "manager" && userData.role === "admin")
        throw new TRPCError({
          code: "UNAUTHORIZED",
          message: "Cannot set role higher than your own!!!",
        });

      return await userService.update({
        ...userData,
        updatedById: currentUserId,
        updatedAt: new Date(),
      });
    }),
  oldSearch: createProcedureOldSearch(users),
  simpleSearch: createProcedureSimpleSearch(users),
});
