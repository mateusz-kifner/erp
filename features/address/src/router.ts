// Ported 1:1 from the legacy app (src/server/api/address/router.ts).
import { addresses } from "./schema";
import { insertAddressZodSchema, updateAddressZodSchema } from "./validator";
import {
  createProcedureGetAll,
  employeeProcedure,
  router,
} from "@bluevoid/trpc";
import addressService from "./service";
import { z } from "zod";

export const addressRouter = router({
  getAll: createProcedureGetAll(addresses),

  getById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => await addressService.getById(id)),

  create: employeeProcedure
    .input(insertAddressZodSchema)
    .mutation(async ({ input: addressData }) => addressService.create(addressData)),

  deleteById: employeeProcedure
    .input(z.number())
    .mutation(async ({ input: id }) => addressService.deleteById(id)),

  update: employeeProcedure
    .input(updateAddressZodSchema)
    .mutation(async ({ input: addressData }) => addressService.update(addressData)),
});