// zod input schemas for the chat router — validation at the boundary per
// docs/step4-ws-design.md §5.4 (the repo's convention; v11 surfaces Zod
// errors in the error payload). Limits: body 1–4000 chars (trimmed),
// title 1–100, userIds 1–50 of varchar(255)-length ids, limit 1–100
// default 50, beforeId optional positive int.
//
// `lastEventId` (the resume cursor) is deliberately absent: it belongs
// to `chat.events.subscribe`, which is stage B (design §8).
import { z } from "zod";

export const createDmZodSchema = z.object({
  userId: z.string().min(1).max(255),
});

export const createGroupZodSchema = z.object({
  title: z.string().trim().min(1).max(100),
  // The ADDITIONAL participants (the creator joins regardless — design
  // §2.1 "title + 1–50 additional participants"). Dedupe and the
  // self-exclusion happen in the resolver (§2.4).
  userIds: z.array(z.string().min(1).max(255)).min(1).max(50),
});

export const listMessagesZodSchema = z.object({
  conversationId: z.number().int().positive(),
  beforeId: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(100).default(50),
});

export const sendMessageZodSchema = z.object({
  conversationId: z.number().int().positive(),
  body: z.string().trim().min(1).max(4000),
});

export type CreateDmInput = z.infer<typeof createDmZodSchema>;
export type CreateGroupInput = z.infer<typeof createGroupZodSchema>;
export type ListMessagesInput = z.infer<typeof listMessagesZodSchema>;
export type SendMessageInput = z.infer<typeof sendMessageZodSchema>;