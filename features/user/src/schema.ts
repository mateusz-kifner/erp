// Users and roles, plus the Better Auth account/session/verification
// tables.
//
// Reconciled in the Better Auth stage: the legacy NextAuth-shaped
// account/session/verificationToken tables are replaced by the table
// shapes Better Auth's Drizzle adapter expects (field names verified
// against @better-auth/core 1.7.31 `get-tables`), while everything the
// ERP needs from the legacy user table survives: the `role` enum and
// column (role gating), the nullable name, the varchar(255) id (the
// orders_to_users / email_credentials_to_users foreign keys are
// varchar(255) and Postgres requires FK column types to match), and
// the shared audit metadata.
//
// Deviations from the legacy port, recorded here and in the migration
// commit:
//
// - `emailVerified` changed from timestamp to boolean (Better Auth
//   writes true/false; the legacy timestamp shape cannot hold it).
// - `email` gained a unique constraint (Better Auth looks users up by
//   email; the canonical schema is unique).
// - The `account` table lost the NextAuth-only columns (`type`,
//   `token_type`, `session_state`, integer `expires_at`); Better Auth
//   binds identities via `providerId`/`accountId` and timestamps token
//   expiry (`accessTokenExpiresAt` / `refreshTokenExpiresAt`).
// - `verificationToken` was renamed to `verification` (the model name
//   Better Auth uses; magic-link tokens are stored there).
// - The `user` id stays varchar(255) instead of Better Auth's default
//   text, and `name` stays nullable instead of notNull — see above.
// - The user table keeps the shared `metadata` audit columns; its
//   `created_at`/`updated_at` double as Better Auth's createdAt /
//   updatedAt (same property names, notNull, DB defaults), and
//   `created_by_id`/`updated_by_id` are inert extras (nullable, so
//   Better Auth's schema check tolerates them).
import { relations } from "drizzle-orm";
import {
  boolean,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";

import { email_credentials_to_users } from "@bluevoid/email/schema";
import { metadata } from "@bluevoid/db/metadata";
import { orders_to_users } from "@bluevoid/order/schema";

export const roleEnum = pgEnum("role", [
  "normal",
  "employee",
  "manager",
  "admin",
]);

export const users = pgTable("user", {
  id: varchar("id", { length: 255 }).notNull().primaryKey(),
  name: varchar("name", { length: 255 }),
  email: varchar("email", { length: 255 }).notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: varchar("image", { length: 255 }),
  role: roleEnum("role").default("normal"),
  ...metadata,
});

export const users_relations = relations(users, ({ many }) => ({
  orders: many(orders_to_users),
  emailCredentials: many(email_credentials_to_users),
  sessions: many(sessions),
}));

export const accounts = pgTable(
  "account",
  {
    id: text("id").notNull().primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (account) => ({
    userIdIdx: index("account_userId_idx").on(account.userId),
    providerAccountIdx: index("account_providerId_accountId_idx").on(
      account.providerId,
      account.accountId,
    ),
  }),
);

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}));

export const sessions = pgTable(
  "session",
  {
    id: text("id").notNull().primaryKey(),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (session) => ({
    tokenIdx: unique("session_token_unique").on(session.token),
    userIdIdx: index("session_userId_idx").on(session.userId),
  }),
);

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}));

export const verification = pgTable(
  "verification",
  {
    id: text("id").notNull().primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (verification) => ({
    identifierIdx: index("verification_identifier_idx").on(
      verification.identifier,
    ),
  }),
);

export type UserRole = (typeof roleEnum.enumValues)[number];
