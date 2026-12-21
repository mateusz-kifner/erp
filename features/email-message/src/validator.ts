// Ported 1:1 from the legacy app
// (src/server/api/email-message/validator.ts). The order router/service
// validate emails attached to orders through `insertEmailMessageZodSchema`
// and the `EmailMessage` type; the IMAP fetch pipeline lands in the
// email-domain stage.
import { email_messages } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { idRequiredZodSchema } from "@bluevoid/trpc";

export const selectEmailMessageZodSchema = createSelectSchema(email_messages, {
  headerLines: z.array(z.string()),
});
export const insertEmailMessageZodSchema = createInsertSchema(email_messages, {
  headerLines: z.array(z.string()),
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