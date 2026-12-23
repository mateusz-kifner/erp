// Live text chat tables (step 4).
//
// Implemented exactly per docs/step4-ws-design.md §2.3: three tables —
// chat_conversations (dmKey + partial unique index = one DM per user
// pair, enforced by the DB), chat_conversation_participants (unique per
// conversation+user) and chat_messages (index (conversation_id, id) for
// cursor pagination). FK types match `users.id`, which is varchar(255)
// (the same reconciliation the user schema documents); every table
// carries the shared `...metadata` audit spread like every other table
// in the monorepo.
//
// Recorded deviations from the design's code block: none — the partial
// index is expressed through drizzle's `.where()` (supported by the
// pinned drizzle-orm 0.45.4) instead of hand-written SQL; index names
// follow the repo's `<table>_<columns>_idx` convention (the design
// names the indexes only structurally).
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgTable,
  serial,
  text,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

import { metadata } from "@bluevoid/db/metadata";
import { users } from "@bluevoid/user/schema";

export const chatConversations = pgTable(
  "chat_conversations",
  {
    id: serial("id").primaryKey(),
    kind: varchar("kind", { length: 16 }).$type<"dm" | "group">().notNull(),
    // Groups only; required on group creation (design §2.1/§2.3).
    title: varchar("title", { length: 255 }),
    // kind="dm": `${min(userId)}:${max(userId)}`, else null. varchar(515)
    // covers two varchar(255) ids plus the separator with room to spare.
    dmKey: varchar("dm_key", { length: 515 }),
    ...metadata,
  },
  (table) => ({
    // One DM per user pair, enforced by the DB (design §2.3): partial
    // unique index — group rows (kind <> 'dm', dmKey NULL) never collide.
    dmKeyIdx: uniqueIndex("chat_conversations_dm_key_idx")
      .on(table.dmKey)
      .where(sql`${table.kind} = 'dm'`),
  }),
);

export const chatConversationParticipants = pgTable(
  "chat_conversation_participants",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    // varchar(255) to match users.id (design §2.3 note); restrict keeps
    // audit integrity — nothing in the app deletes users today.
    userId: varchar("user_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    ...metadata,
  },
  (table) => ({
    conversationUserIdx: uniqueIndex(
      "chat_conversation_participants_conversation_id_user_id_idx",
    ).on(table.conversationId, table.userId),
  }),
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: serial("id").primaryKey(),
    conversationId: integer("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    senderId: varchar("sender_id", { length: 255 })
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    body: text("body").notNull(),
    ...metadata,
  },
  (table) => ({
    // History pagination: `id < beforeId ORDER BY id DESC LIMIT n`
    // (design §2.3).
    conversationIdIdx: index("chat_messages_conversation_id_id_idx").on(
      table.conversationId,
      table.id,
    ),
  }),
);

export type ChatConversationKind = "dm" | "group";