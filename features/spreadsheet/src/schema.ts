// Order spreadsheets — the task board data.
// Ported 1:1 from the legacy app (src/server/api/spreadsheet/schema.ts),
// with one deviation: the legacy `data` column was typed with the client
// component's `UniversalMatrix` (react-spreadsheet's Matrix<UniversalCell>),
// which the schema layer cannot import. The structural mirror below keeps
// the same shape; the UI stage swaps in the real react-spreadsheet type
// when it lands.
import { relations } from "drizzle-orm";
import { integer, json, pgTable, serial, varchar } from "drizzle-orm/pg-core";

import { metadata } from "@bluevoid/db/metadata";
import { orders } from "@bluevoid/order/schema";

export type UniversalCell = { value?: unknown } & Record<string, unknown>;

export type UniversalMatrix = UniversalCell[][];

export const spreadsheets = pgTable("spreadsheets", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }),
  data: json("data").$type<UniversalMatrix>().default([]),
  orderId: integer("order_id").references(() => orders.id),
  ...metadata,
});

export const spreadsheets_relations = relations(spreadsheets, ({ one }) => ({
  order: one(orders, {
    fields: [spreadsheets.orderId],
    references: [orders.id],
  }),
}));
