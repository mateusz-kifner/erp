// Ported from the legacy app
// (src/server/api/expense/service.ts).
// Same recorded deviations as the other ported services: lazy getDb()
// instead of an import-time db, and no drizzle prepared statements (the
// legacy `db.query.expenses.findFirst(...).prepare(...)` compile-ahead
// pattern is replaced by the same plain query builder the customer and
// product services use).
import { getDb, type DB } from "@bluevoid/db";
import { expenses } from "../schema";
import { eq } from "drizzle-orm";
import type { MetadataType } from "@bluevoid/trpc";
import type { Expense, UpdatedExpense } from "../validator";

type DBType = DB;

async function getById(id: number): Promise<Expense> {
  const db = getDb();
  const expense = await db.query.expenses.findFirst({
    where: eq(expenses.id, id),
  });
  if (!expense)
    throw new Error(`[ExpenseService]: Could not find expense with id ${id}`);
  return expense;
}

async function create(
  expenseData: Partial<Expense>,
  tx: DBType = getDb(),
): Promise<Expense> {
  const newExpense = await tx
    .insert(expenses)
    .values(expenseData)
    .returning();
  if (!newExpense[0])
    throw new Error(
      `[ExpenseService]: Could not create expense with name ${expenseData?.name}`,
    );
  return newExpense[0];
}

async function deleteById(id: number, tx: DBType = getDb()): Promise<Expense> {
  const deletedExpense = await tx
    .delete(expenses)
    .where(eq(expenses.id, id))
    .returning();
  if (!deletedExpense[0])
    throw new Error(`[ExpenseService]: Could not delete expense with id ${id}`);
  return deletedExpense[0];
}

async function update(
  expenseData: UpdatedExpense & MetadataType,
  tx: DBType = getDb(),
): Promise<Expense> {
  const { id, ...dataToUpdate } = expenseData;
  const updatedExpense = await tx
    .update(expenses)
    .set(dataToUpdate)
    .where(eq(expenses.id, id))
    .returning();
  if (!updatedExpense[0])
    throw new Error(`[ExpenseService]: Could not update expense with id ${id}`);
  return updatedExpense[0];
}

const expenseService = { getById, create, deleteById, update };

export default expenseService;