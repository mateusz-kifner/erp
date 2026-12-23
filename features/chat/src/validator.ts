// zod input schemas for the chat router — validation at the boundary per
// docs/step4-ws-design.md §5.4 (the repo's convention; v11 surfaces Zod
// errors in the error payload). Limits: body 1–4000 chars (trimmed),
// title 1–100, userIds 1–50 of varchar(255)-length ids, limit 1–100
// default 50, beforeId optional positive int.
//
// `lastEventId` (the resume cursor) belongs to `chat.events.subscribe`
// (stage B, design §2.4): declared optional here because the tRPC HTTP
// layer injects it into the raw subscription input from the SSE
// `Last-Event-ID` header (or the `lastEventId` query param) — verified
// against the pinned @trpc/server 11.37.2 dist. The initial connect
// sends no input at all, hence the `.prefault({})`: undefined parses
// to `{}` so the resolver always sees an object.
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

/**
 * `chat.events.subscribe` input (design §2.4): `lastEventId` is the
 * resume cursor the HTTP layer injects from the SSE `Last-Event-ID`
 * header. Plain string — a non-numeric value simply skips the replay
 * (the resolver guards with parseInt), rather than failing the stream.
 * `.prefault({})` covers the initial connect, which sends no input.
 */
export const subscribeEventsZodSchema = z
  .object({
    lastEventId: z.string().optional(),
  })
  .prefault({});

export type CreateDmInput = z.infer<typeof createDmZodSchema>;
export type CreateGroupInput = z.infer<typeof createGroupZodSchema>;
export type ListMessagesInput = z.infer<typeof listMessagesZodSchema>;
export type SendMessageInput = z.infer<typeof sendMessageZodSchema>;
export type SubscribeEventsInput = z.infer<typeof subscribeEventsZodSchema>;