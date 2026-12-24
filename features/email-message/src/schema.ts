// Fetched email messages and their attachments.
// Ported 1:1 from the legacy app (src/server/api/email-message/schema/*.ts
// — the legacy two-file split is merged here; shapes unchanged). Note the
// legacy quirk kept as-is: the join table's message column is named
// "email_messages_id".
//
// Step 6.4 stage S1 (docs/step6-email-modernization-plan.md §3.1) made
// this the client's store: `seen`/`starred` (read/flag state), the
// threading refs (`in_reply_to`, `message_references`, `thread_key` —
// named `message_references` because `references` is a SQL reserved
// word) and `uid_validity` (guards best-effort IMAP server ops against
// mailbox recreation). The indexes below are the plan's §3.1/§3.7 set:
// unread badges hit (mailbox, seen); the list query hits
// (mailbox, date desc, id desc) with keyset pagination; thread grouping
// hits (thread_key); the unique partial index makes sync idempotency a
// DB invariant (the legacy read-then-insert guard, transfer.ts, stays —
// the index closes the race). Additive-only: every column is nullable
// or defaulted, no existing row shape changes.
import { relations, sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

import { metadata } from "@bluevoid/db/metadata";
import { files } from "@bluevoid/file/schema";
import { orders_to_email_messages } from "@bluevoid/order/schema";

export const email_messages = pgTable(
  "email_messages",
  {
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
    // Step 6.4 stage S1 (plan §3.1): the columns that turn this table
    // into the client's store. Additive — every column is nullable or
    // defaulted, so existing rows and inserts are unaffected.
    seen: boolean("seen").notNull().default(false),
    starred: boolean("starred").notNull().default(false),
    // Threading refs. `message_references` (not `references` — SQL
    // reserved word) stores the References header chain, space-joined.
    inReplyTo: varchar("in_reply_to", { length: 255 }),
    messageReferences: text("message_references"),
    // Grouping key: first reference when present, else the normalized
    // subject (see ./threading.ts). Computed at sync/transfer and on
    // compose send.
    threadKey: varchar("thread_key", { length: 255 }),
    // IMAP UIDVALIDITY of the mailbox at sync time — guards
    // best-effort server ops (S3+) against mailbox recreation.
    uidValidity: integer("uid_validity"),
    ...metadata,
  },
  (table) => ({
    // Unread badges: count where mailbox + !seen (plan §3.7/§6.3).
    mailboxSeenIdx: index("email_messages_mailbox_seen_idx").on(
      table.mailbox,
      table.seen,
    ),
    mailboxStarredIdx: index("email_messages_mailbox_starred_idx").on(
      table.mailbox,
      table.starred,
    ),
    threadKeyIdx: index("email_messages_thread_key_idx").on(table.threadKey),
    // List pagination: keyset (date, id) DESC per folder (plan §2 row
    // 33, §3.7).
    mailboxDateIdIdx: index("email_messages_mailbox_date_id_idx").on(
      table.mailbox,
      table.date.desc(),
      table.id.desc(),
    ),
    // Sync idempotency as a DB invariant (plan §3.1): the legacy
    // read-then-insert guard stays, the unique partial index closes
    // the race. NULL uids (DB-side Sent/Drafts rows) never collide.
    clientUserMailboxUidIdx: uniqueIndex(
      "email_messages_client_user_mailbox_uid_idx",
    )
      .on(table.clientUser, table.mailbox, table.messageUid)
      .where(sql`${table.messageUid} IS NOT NULL`),
  }),
);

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
