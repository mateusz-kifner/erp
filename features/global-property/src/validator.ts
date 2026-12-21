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
// NOTE (drizzle-zod 0.8, recorded): overrides apply AS-IS, so the nullable
// `data` column (DB default `ARRAY[]`) would become REQUIRED in insert/
// update — drizzle-zod 0.5 (legacy) wrapped overridden columns
// `.nullable().optional()` in the insert loop. The wrappers below restore
// the legacy effective schema (the settings UI creates/updates rows with
// partial payloads).
export const insertGlobalPropertiesZodSchema = createInsertSchema(
  global_properties,
  {
    data: z.array(z.string()).nullable().optional(),
  },
);

export const updateGlobalPropertiesZodSchema = createInsertSchema(
  global_properties,
  {
    data: z.array(z.string()).nullable().optional(),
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