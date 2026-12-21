// User validator — the slice the ORDER domain needs.
//
// Deviation from the legacy port (src/server/api/user/validator.ts),
// recorded: legacy derived `insertUserZodSchema` from the NextAuth-era
// users table (username/password columns); the new users table is the
// Better Auth shape reconciled in the auth stage. The order validator
// only ever validates EMPLOYEE objects attached to an order (it reads
// `.id` off them), so this mirrors the legacy omit-audit-columns shape
// against the CURRENT table. The user-management router and the full
// validator surface land in the user-domain stage.
import { users } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";

export const selectUserZodSchema = createSelectSchema(users);
export const insertUserZodSchema = createInsertSchema(users).omit({
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
});

export const updateUserZodSchema = insertUserZodSchema.merge(
  z.object({ id: z.string(), email: z.email().optional() }),
);

export type User = typeof users.$inferSelect;
export type NewUser = z.infer<typeof insertUserZodSchema>;
export type UpdatedUser = z.infer<typeof updateUserZodSchema>;