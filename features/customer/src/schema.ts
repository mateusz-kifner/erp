// Customers.
// Ported 1:1 from the legacy app (src/server/api/customer/schema.ts).
import { relations } from "drizzle-orm";
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  varchar,
} from "drizzle-orm/pg-core";

import { addresses } from "@bluevoid/address/schema";
import { metadata } from "@bluevoid/db/metadata";

export const customers = pgTable("customers", {
  id: serial("id").primaryKey(),
  username: varchar("username", { length: 255 }).default(""),
  firstname: varchar("firstname", { length: 255 }).default(""),
  lastname: varchar("lastname", { length: 255 }).default(""),
  email: varchar("email", { length: 255 }).default(""),
  phoneNumber: varchar("phone_number", { length: 255 }).default(""),
  companyName: varchar("company_name", { length: 255 }).default(""),
  notes: text("notes").default("<p></p>"),
  addressId: integer("address_id").references(() => addresses.id, {
    onDelete: "cascade",
  }),
  isTemplate: boolean("is_template").default(false),
  ...metadata,
});

export const customers_relations = relations(customers, ({ one }) => ({
  address: one(addresses, {
    fields: [customers.addressId],
    references: [addresses.id],
  }),
}));
