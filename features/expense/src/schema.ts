// Expenses.
// Ported 1:1 from the legacy app (src/server/api/expense/schema.ts).
import { sql } from "drizzle-orm";
import {
  boolean,
  decimal,
  json,
  pgTable,
  serial,
  varchar,
} from "drizzle-orm/pg-core";

import { metadata } from "@bluevoid/db/metadata";

export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).default(""),
  cost: decimal("cost", { precision: 10, scale: 2 }).default(sql`'0'::int`),
  expenseData: json("expense_data")
    .$type<{ name?: string; amount?: number }[]>()
    .default([]),
  isTemplate: boolean("is_template").default(false),

  ...metadata,
});
