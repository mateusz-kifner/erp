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