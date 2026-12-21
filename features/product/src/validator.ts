// Ported 1:1 from the legacy app (src/server/api/product/validator.ts).
// drizzle-zod upgraded to the zod-4-compatible line (0.8.x); the schema
// shapes are unchanged.
import { products } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { idRequiredZodSchema } from "@bluevoid/trpc";

// NOTE (drizzle-zod 0.8, recorded): overrides are applied AS-IS, so a
// column override on a nullable column with a DB default becomes REQUIRED
// here — while drizzle-zod 0.5 (the legacy version) wrapped overridden
// columns in its insert loop with `.nullable().optional()` (notNull=false)
// and in its select loop with `.nullable()`. The wrappers below restore
// the legacy EFFECTIVE schema. This is not cosmetic: the order page
// creates products without colors/sizes (the DB defaults fill `ARRAY[]`),
// `product.update` sends a single field at a time, and the order validator
// embeds `insertProductZodSchema.array()` for by-value product relations.
export const selectProductZodSchema = createSelectSchema(products, {
  colors: z.array(z.string()).nullable(),
  sizes: z.array(z.string()).nullable(),
});

export const insertProductZodSchema = createInsertSchema(products, {
  colors: z.array(z.string()).nullable().optional(),
  sizes: z.array(z.string()).nullable().optional(),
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