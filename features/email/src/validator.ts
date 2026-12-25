// Ported 1:1 from the legacy app
// (src/server/api/email/validator.ts). The legacy drizzle-zod 0.5
// `createInsertSchema` left every column optional because all of them
// carry DB defaults; drizzle-zod 0.8 (recorded in the email-message
// validator port) keeps that behavior for defaulted columns, so no
// override wrappers are needed here.
import { email_credentials } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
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

// ---------------------------------------------------------------------------
// Step 6.4 stage S6 — the send pipeline input (plan §7 row S6: zod
// boundary for the compose payload; §2 row 32: compose v1 is To-only
// with plain addresses — display names / cc / bcc land with the
// address-table follow-up, so the boundary stays strict).
// ---------------------------------------------------------------------------

/**
 * Body cap — best judgment (the plan specifies none; recorded). The DB
 * columns are unbounded text; the cap protects the transport against a
 * runaway payload while staying far above any real compose body.
 */
const MAX_BODY_LENGTH = 1_000_000;

/**
 * Recipient cap — best judgment (recorded). The joined header must fit
 * the varchar(255) `to` column (§8 risk 5 keeps the legacy column
 * shape), and 10 plain addresses already leave little room for display
 * names the v1 boundary does not accept.
 */
const MAX_TO_ADDRESSES = 10;

/**
 * Attachment count cap — best judgment (recorded, the plan specifies
 * none): mirrors MAX_TO_ADDRESSES in this same boundary (a compose v1
 * sends to at most 10 recipients and attaches at most 10 files). The
 * TOTAL-SIZE cap is not zod-enforceable (it sums the `files.size`
 * columns — ./attachments.ts owns it, with its own typed denial).
 */
const MAX_SEND_ATTACHMENTS = 10;

/**
 * S8 (plan §7 row S8): one compose attachment reference — a `files`
 * row (uploaded via the existing /api/upload pipeline) plus its
 * download token. The token is the capability ./attachments.ts checks
 * against the file row (the /api/files route's gate — recorded there);
 * unknown ids and mismatches are indistinguishable NOT_FOUND. Plain
 * object boundary (unknown keys strip — the schema's established rule).
 */
export const sendAttachmentRefZodSchema = z.object({
  fileId: z.number().int().positive(),
  // Omitted/empty for public files (empty token, the /api/files
  // route's rule); exact match required otherwise. Bounded to the
  // token column's width.
  token: z.string().max(32).optional(),
});
export type SendAttachmentRef = z.infer<typeof sendAttachmentRefZodSchema>;

export const sendEmailZodSchema = z
  .object({
    credentialId: z.number().int(),
    // Validated addresses (zod 4 `z.email()`, the features/user
    // precedent), joined server-side with ", " for the To header and
    // the `to` column; the join is bounded to the column width.
    to: z
      .array(z.email().max(255))
      .min(1)
      .max(MAX_TO_ADDRESSES)
      .refine((addresses) => addresses.join(", ").length <= 255, {
        message: "Recipients exceed the 255-character limit",
      }),
    // Empty subject allowed (clients do); bounded to the column width.
    subject: z.string().max(255),
    // At least one non-empty body alternative (refine below).
    html: z.string().max(MAX_BODY_LENGTH).optional(),
    text: z.string().max(MAX_BODY_LENGTH).optional(),
    // Reply: the email_messages row being answered. The server derives
    // In-Reply-To/References from it (S5 handoff rule) — clients never
    // send raw threading headers.
    replyToMessageId: z.number().int().positive().optional(),
    // S7 draft consumption (§4.4: "sending deletes the draft row"; §7
    // row S7: "send consumes+deletes draft"). The draft row this send
    // consumes — resolved + validated BEFORE the SMTP send (a
    // foreign/unknown/non-draft id fails with NOT_FOUND and nothing is
    // sent), deleted after the Sent row persists. When given without
    // replyToMessageId, the sent reply inherits the draft's stored
    // threading columns (the §4.4 carry rule's other half).
    draftId: z.number().int().positive().optional(),
    // S8 compose attachments (§7 row S8: "wire `files` rows into send";
    // §2 row 3: sent attachments are files rows referenced by the sent
    // row). References to already-uploaded files — the server resolves
    // them under the download token gate, enforces the total-size cap
    // and reads the buffers (./attachments.ts). The Sent row's join
    // rows are written from the resolved ids after the SMTP send.
    attachments: z
      .array(sendAttachmentRefZodSchema)
      .max(MAX_SEND_ATTACHMENTS)
      .optional(),
  })
  .refine(
    (value) =>
      (value.html !== undefined && value.html.trim() !== "") ||
      (value.text !== undefined && value.text.trim() !== ""),
    { message: "At least one of html/text must be non-empty" },
  );
export type SendEmailInput = z.infer<typeof sendEmailZodSchema>;

// ---------------------------------------------------------------------------
// Step 6.4 stage S9 — the sync engine input (plan §6.2: "email.sync
// mutation (input: credentialId, mailbox)"; §7 row S9 adds the
// email.syncStatus query on the same boundary). Plain-object boundary
// (unknown keys strip — the schema's established rule).
// ---------------------------------------------------------------------------

export const syncMailboxZodSchema = z.object({
  // The credential to sync — scoped through the caller's assignments
  // by getImapAuth (NOT_FOUND for foreign/unknown ids, the S2 rule).
  credentialId: z.number().int(),
  // Any mailbox path; the seeded state rows and the legacy procedures
  // default to INBOX. Bounded to the column width (varchar 255).
  mailbox: z.string().min(1).max(255).default("INBOX"),
});
export type SyncMailboxInput = z.infer<typeof syncMailboxZodSchema>;

// ---------------------------------------------------------------------------
// Step 6.4 stage S10 — the email events subscription input (plan §6.2:
// "`email.events.subscribe` subscription (input `{ credentialId? }`)").
// `lastEventId` is the SSE resume cursor: the tRPC HTTP layer injects
// it into the RAW input BEFORE parsing, from the `Last-Event-ID` header
// or the `lastEventId` query param (stage-B report §2.0/§4) — hence
// `.prefault({})`: the initial connect sends no input at all, and on
// resume the injected value must survive into the parse. Chat
// precedent: `subscribeEventsZodSchema` (features/chat/src/
// validator.ts).
// ---------------------------------------------------------------------------

export const subscribeEmailEventsZodSchema = z
  .object({
    // Scope filter: when present, only this credential's events flow —
    // validated against the caller's assignments (NOT_FOUND for
    // foreign/unknown ids, the S2 existence-hiding rule). Absent =
    // every credential assigned to the caller (the server filters at
    // publish time either way). Positive ints only: ids are serial
    // positives; anything else could never be assigned.
    credentialId: z.number().int().positive().optional(),
    // The tracked new-mail id (an `email_messages.id`) the client last
    // saw — the SSE `Last-Event-ID` resume cursor.
    lastEventId: z.string().optional(),
  })
  .prefault({});
export type SubscribeEmailEventsInput = z.infer<
  typeof subscribeEmailEventsZodSchema
>;

// ---------------------------------------------------------------------------
// Step 6.4 stage S11 — the Google OAuth status input (plan §5.1 gate 3,
// §7 row S11 "flag-gated procedures"). The credential to inspect —
// scoped through the caller's assignments server-side (NOT_FOUND for
// foreign/unknown ids, the S2 existence-hiding rule). Plain-object
// boundary (unknown keys strip — the schema's established rule).
// ---------------------------------------------------------------------------

export const googleStatusZodSchema = z.object({
  credentialId: z.number().int().positive(),
});
export type GoogleStatusInput = z.infer<typeof googleStatusZodSchema>;