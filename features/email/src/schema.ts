// IMAP email credentials and their user assignments.
// Ported 1:1 from the legacy app (src/server/api/email/schema/*.ts — the
// legacy two-file split is merged here; shapes unchanged). Note the
// legacy quirk kept as-is: the `secure` column is named "boolean" in the
// database.
import { relations } from "drizzle-orm";
import {
  boolean,
  integer,
  pgTable,
  primaryKey,
  serial,
  varchar,
} from "drizzle-orm/pg-core";

import { metadata } from "@bluevoid/db/metadata";
import { users } from "@bluevoid/user/schema";

export const email_credentials = pgTable("email_credentials", {
  id: serial("id").primaryKey(),
  host: varchar("host", { length: 255 }).default(""),
  port: integer("port").notNull().default(993),
  user: varchar("user", { length: 255 }).default(""),
  protocol: varchar("protocol", { length: 255 }).default("imap"),
  password: varchar("password", { length: 255 }).default(""),
  secure: boolean("boolean").default(true),
  ...metadata,
});

export const email_credentials_relations = relations(
  email_credentials,
  ({ many }) => ({
    users: many(email_credentials_to_users),
  }),
);

export const email_credentials_to_users = pgTable(
  "email_credentials_to_users",
  {
    emailCredentialsId: integer("email_credentials_id")
      .notNull()
      .references(() => email_credentials.id),
    userId: varchar("userId", { length: 255 })
      .notNull()
      .references(() => users.id),
  },
  (t) => ({
    pk: primaryKey(t.emailCredentialsId, t.userId),
  }),
);

export const email_credentials_to_users_relations = relations(
  email_credentials_to_users,
  ({ one }) => ({
    emailCredentials: one(email_credentials, {
      fields: [email_credentials_to_users.emailCredentialsId],
      references: [email_credentials.id],
    }),
    users: one(users, {
      fields: [email_credentials_to_users.userId],
      references: [users.id],
    }),
  }),
);
