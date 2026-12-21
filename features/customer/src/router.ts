// Ported 1:1 from the legacy app (src/server/api/customer/router.ts).
// The order page's customer view needs this router (getFullById /
// getById / getRelatedAddress / create / update / deleteById + search).
import { customers } from "./schema";
import {
  insertCustomerWithRelationZodSchema,
  updateCustomerZodSchema,
} from "./validator";
import {
  createProcedureOldSearch,
  createProcedureSimpleSearch,
  employeeProcedure,
  router,
} from "@bluevoid/trpc";
import customerService from "./service";
import { z } from "zod";

export const customerRouter = router({
  getFullById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => await customerService.getFullById(id)),

  getById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => await customerService.getById(id)),
  getRelatedAddress: employeeProcedure
    .input(z.number())
    .query(
      async ({ input: orderId }) =>
        await customerService.addressRelation.get(orderId),
    ),
  create: employeeProcedure
    .input(insertCustomerWithRelationZodSchema)
    .mutation(async ({ input: customerData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await customerService.create({
        ...customerData,
        createdById: currentUserId,
        updatedById: currentUserId,
      });
    }),

  deleteById: employeeProcedure
    .input(z.number())
    .mutation(async ({ input: id }) => await customerService.deleteById(id)),

  update: employeeProcedure
    .input(updateCustomerZodSchema)
    .mutation(async ({ input: customerData, ctx }) => {
      const currentUserId = ctx.session.user.id;

      return await customerService.update({
        ...customerData,
        updatedById: currentUserId,
        updatedAt: new Date(),
      });
    }),

  oldSearch: createProcedureOldSearch(customers),
  simpleSearch: createProcedureSimpleSearch(customers),
});