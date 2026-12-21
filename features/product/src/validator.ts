// Ported 1:1 from the legacy app (src/server/api/product/validator.ts).
// drizzle-zod upgraded to the zod-4-compatible line (0.8.x); the schema
// shapes are unchanged.
import { products } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { idRequiredZodSchema } from "@bluevoid/trpc";

export const selectProductZodSchema = createSelectSchema(products, {
  colors: z.array(z.string()),
  sizes: z.array(z.string()),
});

export const insertProductZodSchema = createInsertSchema(products, {
  colors: z.array(z.string()),
  sizes: z.array(z.string()),
}).omit({
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
});

export const updateProductZodSchema =
  insertProductZodSchema.merge(idRequiredZodSchema);

export type Product = typeof products.$inferSelect;
export type NewProduct = typeof products.$inferInsert;
export type UpdatedProduct = z.infer<typeof updateProductZodSchema>;