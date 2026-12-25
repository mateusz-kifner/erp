// Ported 1:1 from the legacy app
// (src/server/api/email-message/validator.ts). The order router/service
// validate emails attached to orders through `insertEmailMessageZodSchema`
// and the `EmailMessage` type; the IMAP fetch pipeline lands in the
// email-domain stage.
import { email_messages } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { idRequiredZodSchema } from "@bluevoid/trpc";

// NOTE (drizzle-zod 0.8, recorded): overrides apply AS-IS, so the nullable
// `header_lines` column would become REQUIRED in insert — drizzle-zod 0.5
// (legacy) wrapped overridden columns `.nullable().optional()` in the insert
// loop and `.nullable()` in the select loop. The wrappers below restore the
// legacy effective schema (the order validator embeds this schema for
// by-value email relations).
export const selectEmailMessageZodSchema = createSelectSchema(email_messages, {
  headerLines: z.array(z.string()).nullable(),
});
export const insertEmailMessageZodSchema = createInsertSchema(email_messages, {
  headerLines: z.array(z.string()).nullable().optional(),
}).omit({
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
});

export const updateEmailMessageZodSchema =
  insertEmailMessageZodSchema.merge(idRequiredZodSchema);

export type EmailMessage = typeof email_messages.$inferSelect;
export type NewEmailMessage = z.infer<typeof insertEmailMessageZodSchema>;
export type UpdatedEmailMessage = z.infer<typeof updateEmailMessageZodSchema>;

// ---------------------------------------------------------------------------
// Step 6.4 stage S2 — inbox read API inputs (plan §3.1/§3.7/§9 row S2).
// zod boundaries per repo convention; keyset cursor {date, id} matches
// the (mailbox, date DESC, id DESC) index; limit 1-100 default 50 (the
// service fetches limit+1 to answer hasMore, chat precedent).
// ---------------------------------------------------------------------------

export const emailListCursorZodSchema = z.object({
  date: z.date().nullable(),
  id: z.number().int(),
});
export type EmailListCursor = z.infer<typeof emailListCursorZodSchema>;

export const listEmailMessagesZodSchema = z.object({
  // The single folder discriminator (plan §3.2); "INBOX" when unset.
  mailbox: z.string().min(1).default("INBOX"),
  seen: z.boolean().optional(),
  starred: z.boolean().optional(),
  // Case-insensitive match over subject/from/to/text (§9 row S2).
  query: z.string().min(1).max(200).optional(),
  limit: z.number().int().min(1).max(100).default(50),
  cursor: emailListCursorZodSchema.nullable().optional(),
});
export type ListEmailMessagesInput = z.infer<
  typeof listEmailMessagesZodSchema
>;

// Search differs from list in exactly two ways (plan §9 row S2): the
// query is REQUIRED, and the mailbox is OPTIONAL — unset means "search
// all folders", so no folder default is applied.
export const searchEmailMessagesZodSchema = z.object({
  mailbox: z.string().min(1).optional(),
  query: z.string().min(1).max(200),
  seen: z.boolean().optional(),
  starred: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).default(50),
  cursor: emailListCursorZodSchema.nullable().optional(),
});
export type SearchEmailMessagesInput = z.infer<
  typeof searchEmailMessagesZodSchema
>;

// ---------------------------------------------------------------------------
// Step 6.4 stage S3 — flag mutations + bulk actions (plan §9 row S3:
// `email.setSeen`, `email.setStarred`, `email.bulkAction(ids, op)` with
// ops seen/unseen/star/unstar/trash/move; the trash/move semantics are
// the §3.2 DB-side mailbox update + best-effort IMAP MOVE — the folder
// lifecycle procedures (moveMessage/permanentDelete/restore) are S4).
// ---------------------------------------------------------------------------

export const setSeenZodSchema = z.object({
  id: z.number().int(),
  seen: z.boolean(),
});
export type SetSeenInput = z.infer<typeof setSeenZodSchema>;

export const setStarredZodSchema = z.object({
  id: z.number().int(),
  starred: z.boolean(),
});
export type SetStarredInput = z.infer<typeof setStarredZodSchema>;

// Bulk ids: 1..500 (a best-judgment cap — the plan specifies no size
// limit for S3; duplicates are harmless: the scoped IN(...) select
// collapses them, so `updated` counts unique rows).
const bulkIdsZodSchema = z.array(z.number().int()).min(1).max(500);

// A discriminated union of STRICT variants so `mailbox` (the MOVE
// destination) is REQUIRED exactly for op="move": a mailbox-less move
// is rejected, and a stray mailbox on any other op is rejected too
// (strict objects error on unknown keys instead of stripping them —
// a fail-fast boundary against client bugs).
export const bulkActionZodSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("seen"), ids: bulkIdsZodSchema }),
  z.strictObject({ op: z.literal("unseen"), ids: bulkIdsZodSchema }),
  z.strictObject({ op: z.literal("star"), ids: bulkIdsZodSchema }),
  z.strictObject({ op: z.literal("unstar"), ids: bulkIdsZodSchema }),
  z.strictObject({ op: z.literal("trash"), ids: bulkIdsZodSchema }),
  z.strictObject({
    op: z.literal("move"),
    ids: bulkIdsZodSchema,
    mailbox: z.string().min(1).max(255),
  }),
]);
export type BulkActionOp =
  | "seen"
  | "unseen"
  | "star"
  | "unstar"
  | "trash"
  | "move";
export type BulkActionInput = z.infer<typeof bulkActionZodSchema>;

// ---------------------------------------------------------------------------
// Step 6.4 stage S4 — folder lifecycle (plan §7 row S4:
// `email.moveMessage(id, folder)`, `email.permanentDelete(ids)`,
// `email.restore(id)`). The move destination field is named `mailbox`
// — the column and the S3 bulk-move op use the same name and bounds —
// although the plan's shorthand says "folder".
// ---------------------------------------------------------------------------

export const moveMessageZodSchema = z.object({
  id: z.number().int(),
  // Any IMAP folder path or a DB-side system folder name (plan §3.2);
  // the same bounds as the S3 bulk move destination.
  mailbox: z.string().min(1).max(255),
});
export type MoveMessageInput = z.infer<typeof moveMessageZodSchema>;

export const restoreZodSchema = z.object({
  id: z.number().int(),
});
export type RestoreInput = z.infer<typeof restoreZodSchema>;

// Same 1..500 cap as the bulk ops — permanent delete is a bulk purge
// with the same existence-hiding partial-batch semantics.
export const permanentDeleteZodSchema = z.object({
  ids: bulkIdsZodSchema,
});
export type PermanentDeleteInput = z.infer<typeof permanentDeleteZodSchema>;

// ---------------------------------------------------------------------------
// Step 6.4 stage S5 — threading (plan §7 row S5: the `email.thread(key)`
// sibling query + the thread-grouped list "latest + count", §2 row 13).
// ---------------------------------------------------------------------------

export const threadZodSchema = z.object({
  // A `thread_key` value. Bounded to the column's varchar(255); empty is
  // rejected — per ./threading.ts a message with nothing to group on
  // (no references, no Message-ID, no subject) never gets a key, so no
  // valid empty key exists.
  key: z.string().min(1).max(255),
});
export type ThreadInput = z.infer<typeof threadZodSchema>;

// The thread-grouped list reuses the S2 flat list's input vocabulary
// EXACTLY (mailbox default INBOX, seen/starred/query filters, limit
// 1-100, {date, id} keyset cursor): filters apply to thread MEMBERS and
// the remainder is grouped (recorded decision — the plan's S5 row adds
// no thread-specific filters, and the S12 list pane needs the same
// toolbar vocabulary over the conversation view). Same schema object,
// not a copy — the two lists cannot drift apart.
export const listThreadsZodSchema = listEmailMessagesZodSchema;
export type ListThreadsInput = ListEmailMessagesInput;