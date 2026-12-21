// Ported 1:1 from the legacy app (src/server/api/expense/validator.ts).
import { expenses } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { idRequiredZodSchema } from "@bluevoid/trpc";

// NOTE (drizzle-zod 0.8, recorded): overrides apply AS-IS, so the
// `expenseData` override would become REQUIRED in the insert schema —
// drizzle-zod 0.5 (legacy) wrapped overridden columns in `.nullable()
// .optional()` (insert) / `.nullable()` (select). The `expense_data`
// column is nullable with a DB default of `[]` (verified against the
// migration), so the wrappers below restore the legacy EFFECTIVE schema
// with the same shape the email-message/product validators use. This
// matters: ExpenseAddModal creates expenses without `expenseData` (the
// DB default fills it), and `expense.update` sends one field at a time.
const expenseDataZodSchema = z
  .object({ name: z.string().optional(), amount: z.number().optional() })
  .array();

export const selectExpenseZodSchema = createSelectSchema(expenses, {
  expenseData: expenseDataZodSchema.nullable(),
});
export const insertExpenseZodSchema = createInsertSchema(expenses, {
  expenseData: expenseDataZodSchema.nullable().optional(),
}).omit({
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
});

export const updateExpenseZodSchema =
  insertExpenseZodSchema.merge(idRequiredZodSchema);

export type Expense = z.infer<typeof selectExpenseZodSchema>;
export type NewExpense = z.infer<typeof insertExpenseZodSchema>;
export type UpdatedExpense = z.infer<typeof updateExpenseZodSchema>;