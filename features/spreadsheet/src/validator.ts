// Ported 1:1 from the legacy app (src/server/api/spreadsheet/validator.ts).
import { spreadsheets } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { idRequiredZodSchema } from "@bluevoid/trpc";

export const selectSpreadsheetZodSchema = createSelectSchema(spreadsheets, {
  // Deviation from legacy (recorded): the legacy override typed `data`
  // as a non-null matrix, but the column is NULLABLE in the database
  // (migration: `"data" json DEFAULT '[]'::json`, no NOT NULL), so
  // drizzle 0.45's select rows carry `UniversalMatrix | null` and the
  // service's `Promise<Spreadsheet>` annotations did not typecheck.
  // The override is nullable here to match the database; in practice
  // every row gets the `[]` default, and the UI stage guards for null.
  data: z.array(z.array(z.any())).nullable(),
});

export const insertSpreadsheetZodSchema = createInsertSchema(spreadsheets, {
  // NOTE (drizzle-zod 0.8, recorded): an override on a column with a DB
  // default becomes REQUIRED here (0.5 kept it optional). Harmless: both
  // real callers always send `data` (the order page on create, the
  // spreadsheet editor on update).
  data: z.array(z.array(z.any())),
}).omit({
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
});

export const updateSpreadsheetZodSchema =
  insertSpreadsheetZodSchema.merge(idRequiredZodSchema);

export type Spreadsheet = z.infer<typeof selectSpreadsheetZodSchema>;
export type NewSpreadsheet = z.infer<typeof insertSpreadsheetZodSchema>;
export type UpdatedSpreadsheet = z.infer<typeof updateSpreadsheetZodSchema>;