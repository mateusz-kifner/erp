// Addresses for customers and orders.
// Ported 1:1 from the legacy app (src/server/api/address/schema.ts);
// only the import paths changed (legacy "@/server/..." aliases became
// workspace package imports).
import { relations } from "drizzle-orm";
import { pgTable, serial, varchar } from "drizzle-orm/pg-core";

import { customers } from "@bluevoid/customer/schema";
import { orders } from "@bluevoid/order/schema";

export const addresses = pgTable("addresses", {
  id: serial("id").primaryKey(),
  streetName: varchar("street_name", { length: 255 }).default(""),
  streetNumber: varchar("street_number", { length: 255 }).default(""),
  apartmentNumber: varchar("apartment_number", { length: 255 }).default(""),
  secondLine: varchar("second_line", { length: 255 }).default(""),
  postCode: varchar("post_code", { length: 255 }).default(""),
  city: varchar("city", { length: 255 }).default(""),
  province: varchar("province", { length: 255 }).default("pomorskie"),
});

export const addresses_relations = relations(addresses, ({ many }) => ({
  customers: many(customers),
  order: many(orders),
}));
