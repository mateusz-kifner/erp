// Fetched email messages and their attachments.
// Ported 1:1 from the legacy app (src/server/api/email-message/schema/*.ts
// — the legacy two-file split is merged here; shapes unchanged). Note the
// legacy quirk kept as-is: the join table's message column is named
// "email_messages_id".
import { relations, sql } from "drizzle-orm";
import {
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";

import { metadata } from "@bluevoid/db/metadata";
import { files } from "@bluevoid/file/schema";
import { orders_to_email_messages } from "@bluevoid/order/schema";

export const email_messages = pgTable("email_messages", {
  id: serial("id").primaryKey(),
  subject: varchar("subject", { length: 255 }),
  from: varchar("from", { length: 255 }),
  to: varchar("to", { length: 255 }),
  date: timestamp("date", { precision: 6 }),
  html: text("html"),
  text: text("text"),
  messageId: varchar("message_id", { length: 255 }),
  messageUid: integer("message_uid"),
  mailbox: varchar("mailbox"),
  clientUser: varchar("client_user"),
  headerLines: varchar("header_lines")
    .array()
    .default(sql`ARRAY[]::varchar[]`),
  textAsHtml: text("text_as_html"),
  messageFileId: integer("message_file_id").references(() => files.id),
  ...metadata,
});

export const email_messages_relations = relations(
  email_messages,
  ({ one, many }) => ({
    messageFile: one(files, {
      fields: [email_messages.messageFileId],
      references: [files.id],
    }),
    attachments: many(email_messages_to_files),
    orders: many(orders_to_email_messages),
  }),
);

export const email_messages_to_files = pgTable(
  "email_messages_to_files",
  {
    emailMessageId: integer("email_messages_id")
      .notNull()
      .references(() => email_messages.id),
    fileId: integer("file_id")
      .notNull()
      .references(() => files.id),
  },
  (t) => ({
    pk: primaryKey(t.emailMessageId, t.fileId),
  }),
);

export const email_messages_to_files_relations = relations(
  email_messages_to_files,
  ({ one }) => ({
    emailMessages: one(email_messages, {
      fields: [email_messages_to_files.emailMessageId],
      references: [email_messages.id],
    }),
    files: one(files, {
      fields: [email_messages_to_files.fileId],
      references: [files.id],
    }),
  }),
);
