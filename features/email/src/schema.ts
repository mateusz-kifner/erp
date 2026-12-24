// IMAP email credentials and their user assignments.
// Ported 1:1 from the legacy app (src/server/api/email/schema/*.ts — the
// legacy two-file split is merged here; shapes unchanged). Note the
// legacy quirk kept as-is: the `secure` column is named "boolean" in the
// database.
//
// Step 6.4 stage S1 (docs/step6-email-modernization-plan.md §3.3/§3.4)
// adds the modernization surface, all of it additive:
// - `email_credentials` gains `auth_type` (password|oauth2), the SMTP
//   columns (proper names this time — the legacy `secure`-named-"boolean"
//   quirk is NOT repeated) and `signature`;
// - `email_sync_states` — one row per (credential, mailbox), upserted by
//   the sync engine (stage S9); `status` doubles as the client-visible
//   sync indicator source;
// - `email_oauth_tokens` — Google OAuth tokens in their own table (NOT
//   columns on `email_credentials`) so "tokens never leave the server"
//   is structural: `email.getAllConfigs` hands credential rows to the
//   browser, and this table is unreachable by those queries (stage S11
//   writes them, encrypted).
import { relations } from "drizzle-orm";
import {
  boolean,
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
import { users } from "@bluevoid/user/schema";

export const email_credentials = pgTable("email_credentials", {
  id: serial("id").primaryKey(),
  host: varchar("host", { length: 255 }).default(""),
  port: integer("port").notNull().default(993),
  user: varchar("user", { length: 255 }).default(""),
  protocol: varchar("protocol", { length: 255 }).default("imap"),
  password: varchar("password", { length: 255 }).default(""),
  secure: boolean("boolean").default(true),
  // S1 additions (plan §3.4). `auth_type` carries "password" | "oauth2"
  // (plain varchar + comment, per the plan's code block — drizzle 0.45.4
  // `.$type<>()` does not narrow $inferSelect, so the legacy `protocol`
  // column style is kept).
  authType: varchar("auth_type", { length: 16 })
    .notNull()
    .default("password"),
  smtpHost: varchar("smtp_host", { length: 255 }),
  smtpPort: integer("smtp_port"),
  smtpSecure: boolean("smtp_secure"),
  signature: text("signature"),
  ...metadata,
});

// One row per (credential, mailbox) — plan §3.3. The unique index is the
// upsert target for the sync engine.
export const emailSyncStates = pgTable(
  "email_sync_states",
  {
    id: serial("id").primaryKey(),
    emailCredentialsId: integer("email_credentials_id")
      .notNull()
      .references(() => email_credentials.id, { onDelete: "cascade" }),
    mailbox: varchar("mailbox").notNull(),
    lastUid: integer("last_uid").notNull().default(0),
    uidValidity: integer("uid_validity"),
    // "idle" | "syncing" | "error" (plain varchar + comment, per the
    // plan's §3.3 code block — see the authType note above).
    status: varchar("status", { length: 16 })
      .notNull()
      .default("idle"),
    lastSyncedAt: timestamp("last_synced_at"),
    lastError: text("last_error"),
    ...metadata,
  },
  (table) => ({
    credentialsMailboxIdx: uniqueIndex(
      "email_sync_states_email_credentials_id_mailbox_idx",
    ).on(table.emailCredentialsId, table.mailbox),
  }),
);

// OAuth tokens, encrypted at rest by the S11 stage (plan §3.4/§5.4).
// Never exported through any router — the table existing separately from
// `email_credentials` is what makes that structural.
export const emailOauthTokens = pgTable(
  "email_oauth_tokens",
  {
    id: serial("id").primaryKey(),
    emailCredentialsId: integer("email_credentials_id")
      .notNull()
      .references(() => email_credentials.id, { onDelete: "cascade" }),
    accessToken: text("access_token").notNull(),
    refreshToken: text("refresh_token"),
    expiresAt: timestamp("expires_at"),
    ...metadata,
  },
  (table) => ({
    credentialsIdx: uniqueIndex(
      "email_oauth_tokens_email_credentials_id_idx",
    ).on(table.emailCredentialsId),
  }),
);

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
