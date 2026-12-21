// Ported 1:1 from the legacy app (src/server/api/order/validator.ts).
import { orders } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { insertAddressZodSchema } from "@bluevoid/address";
import { insertCustomerWithRelationZodSchema } from "@bluevoid/customer";
import { insertEmailMessageZodSchema } from "@bluevoid/email-message";
import { insertFileZodSchema } from "@bluevoid/file";
import { idRequiredZodSchema } from "@bluevoid/trpc";
import { insertProductZodSchema } from "@bluevoid/product";
import { insertSpreadsheetZodSchema } from "@bluevoid/spreadsheet";
import { insertUserZodSchema } from "@bluevoid/user";

export const selectOrderWithoutRelationsZodSchema = createSelectSchema(orders);
export const insertOrderWithoutRelationsZodSchema = createInsertSchema(
  orders,
).omit({
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
});

const insertOrderRelationsByValueZodSchema = z.object({
  files: insertFileZodSchema.array().optional(),
  products: insertProductZodSchema.array().optional(),

  employees: insertUserZodSchema.array().optional(),

  emails: insertEmailMessageZodSchema.array().optional(),

  spreadsheets: insertSpreadsheetZodSchema.array().optional(),

  customer: insertCustomerWithRelationZodSchema.optional(),
  address: insertAddressZodSchema.optional(),
});

const insertOrderRelationsZodSchema = z.object({
  files: z.number().array().optional(),
  products: z.number().array().optional(),

  employees: z.string().array().optional(),

  emails: z.number().array().optional(),

  spreadsheets: z.number().array().optional(),

  customer: insertCustomerWithRelationZodSchema.optional(),
  address: insertAddressZodSchema.optional(),
});

export const selectOrderByValueZodSchema =
  selectOrderWithoutRelationsZodSchema.merge(
    insertOrderRelationsByValueZodSchema,
  );

export const insertOrderByValueZodSchema =
  insertOrderWithoutRelationsZodSchema.merge(
    insertOrderRelationsByValueZodSchema,
  );

export const selectOrderZodSchema = selectOrderWithoutRelationsZodSchema.merge(
  insertOrderRelationsZodSchema,
);

export const insertOrderZodSchema = insertOrderWithoutRelationsZodSchema.merge(
  insertOrderRelationsZodSchema,
);

export const updateOrderZodSchema =
  insertOrderZodSchema.merge(idRequiredZodSchema);

export type OrderWithoutRelations = z.infer<
  typeof selectOrderWithoutRelationsZodSchema
>;
export type NewOrder = z.infer<typeof insertOrderByValueZodSchema>;
export type Order = z.infer<typeof selectOrderByValueZodSchema>;
export type UpdatedOrder = z.infer<typeof updateOrderZodSchema>;

export type NewOrderWithRelationsByIds = z.infer<typeof insertOrderZodSchema>;