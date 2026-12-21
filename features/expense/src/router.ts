// Ported from the legacy app (src/server/api/expense/router.ts).
// `createTRPCRouter` -> the shared `router` from @bluevoid/trpc; the
// search factories moved from src/server/api/procedures.ts to
// @bluevoid/trpc. Auth gating (employeeProcedure) unchanged.
//
// Recorded bug fix (stage B decision): the legacy `getById` query called
// `expenseService.deleteById(id)` — a READ that DELETED the row, so the
// expense page's initial fetch would have destroyed the expense it was
// loading (the legacy barcode router, a copy of this one, carries the
// same bug). Fixed to `expenseService.getById(id)`; the procedure shape
// (query, z.number input) and gating are unchanged.
import { z } from "zod";
import { expenses } from "./schema";
import { insertExpenseZodSchema, updateExpenseZodSchema } from "./validator";
import {
  createProcedureOldSearch,
  createProcedureSimpleSearch,
  employeeProcedure,
  router,
} from "@bluevoid/trpc";
import expenseService from "./service";

export const expenseRouter = router({
  getById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => await expenseService.getById(id)),

  create: employeeProcedure
    .input(insertExpenseZodSchema)
    .mutation(async ({ input: expenseData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await expenseService.create({
        ...expenseData,
        createdById: currentUserId,
        updatedById: currentUserId,
      });
    }),

  deleteById: employeeProcedure
    .input(z.number())
    .mutation(async ({ input: id }) =>
      await expenseService.deleteById(id),
    ),

  update: employeeProcedure
    .input(updateExpenseZodSchema)
    .mutation(async ({ input: expenseData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await expenseService.update({
        ...expenseData,
        updatedById: currentUserId,
        updatedAt: new Date(),
      });
    }),

  oldSearch: createProcedureOldSearch(expenses),
  simpleSearch: createProcedureSimpleSearch(expenses),
});