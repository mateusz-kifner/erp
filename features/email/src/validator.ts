// Ported 1:1 from the legacy app
// (src/server/api/email/validator.ts). The legacy drizzle-zod 0.5
// `createInsertSchema` left every column optional because all of them
// carry DB defaults; drizzle-zod 0.8 (recorded in the email-message
// validator port) keeps that behavior for defaulted columns, so no
// override wrappers are needed here.
import { email_credentials } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import type { z } from "zod";
import { idRequiredZodSchema } from "@bluevoid/trpc";

export const selectEmailCredentialZodSchema =
  createSelectSchema(email_credentials);
export const insertEmailCredentialZodSchema = createInsertSchema(
  email_credentials,
).omit({
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
});

export const updateEmailCredentialZodSchema =
  insertEmailCredentialZodSchema.merge(idRequiredZodSchema);

export type EmailCredential = typeof email_credentials.$inferSelect;
export type NewEmailCredential = z.infer<typeof insertEmailCredentialZodSchema>;
export type UpdatedEmailCredential = z.infer<
  typeof updateEmailCredentialZodSchema
>;