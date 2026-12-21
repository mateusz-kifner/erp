// Ported 1:1 from the legacy app (src/server/api/spreadsheet/router.ts).
// The order page needs this router to function (add/remove spreadsheet
// tabs, the spreadsheet editor reads/writes cells through it).
import {
  createProcedureOldSearch,
  createProcedureSimpleSearch,
  employeeProcedure,
  router,
} from "@bluevoid/trpc";

import { spreadsheets } from "./schema";
import {
  insertSpreadsheetZodSchema,
  updateSpreadsheetZodSchema,
} from "./validator";
import { z } from "zod";
import spreadsheetService from "./service";

export const spreadsheetRouter = router({
  getById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => spreadsheetService.getById(id)),

  getManyByIds: employeeProcedure
    .input(z.array(z.number()))
    .query(async ({ input: ids }) => spreadsheetService.getManyByIds(ids)),

  create: employeeProcedure
    .input(insertSpreadsheetZodSchema)
    .mutation(async ({ input: userData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await spreadsheetService.create({
        ...userData,
        createdById: currentUserId,
        updatedById: currentUserId,
      });
    }),

  deleteById: employeeProcedure
    .input(z.number())
    .mutation(async ({ input: id }) => spreadsheetService.deleteById(id)),

  update: employeeProcedure
    .input(updateSpreadsheetZodSchema)
    .mutation(async ({ input: userData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await spreadsheetService.update({
        ...userData,
        updatedById: currentUserId,
        updatedAt: new Date(),
      });
    }),

  oldSearch: createProcedureOldSearch(spreadsheets),
  simpleSearch: createProcedureSimpleSearch(spreadsheets),
});