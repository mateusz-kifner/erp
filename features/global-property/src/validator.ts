// Ported 1:1 from the legacy app
// (src/server/api/global-property/validator.ts).
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { idRequiredZodSchema } from "@bluevoid/trpc";
import { global_properties } from "./schema";

export const selectGlobalPropertiesZodSchema = createSelectSchema(
  global_properties,
  {
    // Deviation from legacy (recorded): the column is NULLABLE in the
    // database (`varchar(255)[] DEFAULT ARRAY[]::varchar[]`, no NOT
    // NULL), so the select override is nullable to match drizzle 0.45's
    // select rows — the legacy non-null override did not typecheck.
    data: z.string().array().nullable(),
  },
);
export const insertGlobalPropertiesZodSchema = createInsertSchema(
  global_properties,
  {
    data: z.array(z.string()),
  },
);

export const updateGlobalPropertiesZodSchema = createInsertSchema(
  global_properties,
  {
    data: z.array(z.string()),
    name: z.string().optional(),
    category: z.string().optional(),
  },
).merge(idRequiredZodSchema);
export type GlobalProperties = z.infer<typeof selectGlobalPropertiesZodSchema>;
export type NewGlobalProperties = z.infer<
  typeof insertGlobalPropertiesZodSchema
>;

export type UpdateGlobalProperties = z.infer<
  typeof updateGlobalPropertiesZodSchema
>;