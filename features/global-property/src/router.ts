// Ported 1:1 from the legacy app
// (src/server/api/global-property/router.ts). The product page's
// size multiselect reads the "size" category through getByCategory.
import { z } from "zod";
import {
  createProcedureOldSearch,
  createProcedureSimpleSearch,
  employeeProcedure,
  managerProcedure,
  router,
} from "@bluevoid/trpc";
import { eq } from "drizzle-orm";
import { global_properties } from "./schema";
import {
  insertGlobalPropertiesZodSchema,
  updateGlobalPropertiesZodSchema,
} from "./validator";
import globalPropertyService from "./service";
import { getDb } from "@bluevoid/db";

export const globalPropertyRouter = router({
  getById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => await globalPropertyService.getById(id)),

  getAll: employeeProcedure.query(async () => {
    const db = getDb();
    return await db.select().from(global_properties);
  }),

  getByCategory: employeeProcedure
    .input(z.string())
    .query(async ({ input: category }) => {
      const db = getDb();
      const propertiesArray = await db
        .select()
        .from(global_properties)
        .where(eq(global_properties.category, category));
      return propertiesArray;
    }),

  create: managerProcedure
    .input(insertGlobalPropertiesZodSchema)
    .mutation(
      async ({ input: globalPropertyData }) =>
        await globalPropertyService.create(globalPropertyData),
    ),

  deleteById: managerProcedure
    .input(z.number())
    .mutation(async ({ input: id }) => globalPropertyService.deleteById(id)),

  update: employeeProcedure
    .input(updateGlobalPropertiesZodSchema)
    .mutation(
      async ({ input: globalPropertyData }) =>
        await globalPropertyService.update(globalPropertyData),
    ),

  oldSearch: createProcedureOldSearch(global_properties),
  simpleSearch: createProcedureSimpleSearch(global_properties),
});