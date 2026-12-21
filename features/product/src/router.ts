// Ported 1:1 from the legacy app (src/server/api/product/router.ts).
// `createTRPCRouter` -> the shared `router` from @bluevoid/trpc; the
// search factories moved from src/server/api/procedures.ts to
// @bluevoid/trpc. Auth gating (employeeProcedure) unchanged.
import { products } from "./schema";
import { insertProductZodSchema, updateProductZodSchema } from "./validator";
import {
  employeeProcedure,
  router,
  createProcedureOldSearch,
  createProcedureSimpleSearch,
} from "@bluevoid/trpc";
import productService from "./service";
import { z } from "zod";

export const productRouter = router({
  getById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => await productService.getById(id)),

  getManyByIds: employeeProcedure
    .input(z.array(z.number()))
    .query(async ({ input: ids }) => await productService.getManyByIds(ids)),

  create: employeeProcedure
    .input(insertProductZodSchema)
    .mutation(async ({ input: productData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await productService.create({
        ...productData,
        createdById: currentUserId,
        updatedById: currentUserId,
      });
    }),

  deleteById: employeeProcedure
    .input(z.number())
    .mutation(async ({ input: id }) => await productService.deleteById(id)),

  update: employeeProcedure
    .input(updateProductZodSchema)
    .mutation(async ({ input: productData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await productService.update({
        ...productData,
        updatedById: currentUserId,
        updatedAt: new Date(),
      });
    }),

  oldSearch: createProcedureOldSearch(products),
  simpleSearch: createProcedureSimpleSearch(products),
});