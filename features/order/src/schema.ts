// Orders and their join tables (files, products, employees, email
// messages).
// Ported 1:1 from the legacy app (src/server/api/order/schema/*.ts — the
// legacy split across orders.ts + four orders_to_*.ts files is merged here
// because the tables are one domain; column names, shapes and relations are
// unchanged).
import { relations } from "drizzle-orm";
import {
  boolean,
  date,
  doublePrecision,
  integer,
  pgTable,
  primaryKey,
  serial,
  varchar,
} from "drizzle-orm/pg-core";

import { addresses } from "@bluevoid/address/schema";
import { customers } from "@bluevoid/customer/schema";
import { metadata } from "@bluevoid/db/metadata";
import { email_messages } from "@bluevoid/email-message/schema";
import { files } from "@bluevoid/file/schema";
import { products } from "@bluevoid/product/schema";
import { spreadsheets } from "@bluevoid/spreadsheet/schema";
import { users } from "@bluevoid/user/schema";

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).default(""),
  status: varchar("status", { length: 255 }).default("planned"),
  notes: varchar("notes", { length: 255 }).default("<p></p>"),
  price: varchar("price", { length: 255 }).default(""),
  isPricePaid: boolean("is_price_paid").default(false),
  isInWarehouse: boolean("is_in_warehouse").default(false),
  isProductOrdered: boolean("is_product_ordered").default(false),
  dateOfCompletion: date("date_of_completion"),
  dateOfAdmission: date("date_of_admission").defaultNow(),
  workstationType: varchar("workstation_type", { length: 255 }).default(
    "not_set", // not_set/screen_printing/foil/dtf/other
  ),
  pickupMethod: varchar("pickup_method", { length: 255 }).default(
    "not_set", // not_set/shipping/in_person/delivery
  ),
  settlement: varchar("settlement", { length: 64 }).default(
    "not_set", // not_set/invoice/receipt
  ),
  workTime: doublePrecision("work_time").default(0.0),
  customerId: integer("customer_id").references(() => customers.id),
  addressId: integer("address_id").references(() => addresses.id, {
    onDelete: "cascade",
  }),
  isArchived: boolean("is_archived").default(false),
  isTemplate: boolean("is_template").default(false),
  ...metadata,
});

export const orders_relations = relations(orders, ({ one, many }) => ({
  address: one(addresses, {
    fields: [orders.addressId],
    references: [addresses.id],
  }),
  customer: one(customers, {
    fields: [orders.customerId],
    references: [customers.id],
  }),
  files: many(orders_to_files),
  products: many(orders_to_products),
  employees: many(orders_to_users),
  emails: many(orders_to_email_messages),
  spreadsheets: many(spreadsheets),
}));

export const orders_to_files = pgTable(
  "orders_to_files",
  {
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    fileId: integer("file_id")
      .notNull()
      .references(() => files.id),
  },
  (t) => ({
    pk: primaryKey(t.orderId, t.fileId),
  }),
);

export const orders_to_files_relations = relations(
  orders_to_files,
  ({ one }) => ({
    orders: one(orders, {
      fields: [orders_to_files.orderId],
      references: [orders.id],
    }),
    files: one(files, {
      fields: [orders_to_files.fileId],
      references: [files.id],
    }),
  }),
);

export const orders_to_products = pgTable(
  "orders_to_products",
  {
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
  },
  (t) => ({
    pk: primaryKey(t.orderId, t.productId),
  }),
);

export const orders_to_products_relations = relations(
  orders_to_products,
  ({ one }) => ({
    orders: one(orders, {
      fields: [orders_to_products.orderId],
      references: [orders.id],
    }),
    products: one(products, {
      fields: [orders_to_products.productId],
      references: [products.id],
    }),
  }),
);

export const orders_to_users = pgTable(
  "orders_to_users",
  {
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    userId: varchar("userId", { length: 255 })
      .notNull()
      .references(() => users.id),
  },
  (t) => ({
    pk: primaryKey(t.orderId, t.userId),
  }),
);

export const orders_to_users_relations = relations(
  orders_to_users,
  ({ one }) => ({
    orders: one(orders, {
      fields: [orders_to_users.orderId],
      references: [orders.id],
    }),
    users: one(users, {
      fields: [orders_to_users.userId],
      references: [users.id],
    }),
  }),
);

export const orders_to_email_messages = pgTable(
  "orders_to_email_messages",
  {
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id),
    emailMessageId: integer("email_message_id")
      .notNull()
      .references(() => email_messages.id),
  },
  (t) => ({
    pk: primaryKey(t.orderId, t.emailMessageId),
  }),
);

export const orders_to_email_messages_relations = relations(
  orders_to_email_messages,
  ({ one }) => ({
    orders: one(orders, {
      fields: [orders_to_email_messages.orderId],
      references: [orders.id],
    }),
    emailMessages: one(email_messages, {
      fields: [orders_to_email_messages.emailMessageId],
      references: [email_messages.id],
    }),
  }),
);
