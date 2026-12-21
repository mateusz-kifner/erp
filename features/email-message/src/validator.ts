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