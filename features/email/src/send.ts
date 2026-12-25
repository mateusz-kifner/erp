// Step 6.4 stage S6 (docs/step6-email-modernization-plan.md §7 row S6,
// §3.2 Sent semantics, §4.4 compose): the send pipeline behind the
// `email.send` procedure.
//
// Order of operations (recorded): authorize the credential => resolve
// the S8 attachment references (./attachments.ts — token capability,
// total-size cap, bytes; every denial lands BEFORE the SMTP send) =>
// derive the threading headers (S5 handoff rule) => generate the
// Message-ID + thread_key via the shared threading module => SMTP send
// FIRST => persist the Sent row + its attachment join rows =>
// best-effort IMAP APPEND. SMTP goes first
// because a Sent row for a message that was never delivered would be a
// lie; the insert is sequential (no transaction — the legacy shape).
//
// Threading (S5 handoff notes):
// - reply References = the target's chain + the target's own Message-ID;
//   In-Reply-To = the target's Message-ID (the seed's
//   THREAD_WYCENA_REFS_* constants are the exact shape: space-joined,
//   oldest first).
// - thread_key is RECOMPUTED at send via deriveThreadKey on the FINAL
//   headers — never a draft's placeholder key (§3.1: "computed at
//   sync/transfer and on compose send"). A new message carries its own
//   Message-ID key; a reply carries the first-reference key.
//
// Scope boundaries (recorded): attachments-by-file-id ARE S8 (landed:
// ./attachments.ts resolves the payload's references under the download
// token gate, the total-size cap and the bytes; the Sent row's join
// rows are written from the resolved ids — plan §7 row S8, §2 row 3).
// Draft consumption IS S7 (§7 row S7: "send consumes+deletes draft";
// §4.4: "sending deletes the draft row") — the `draftId` input resolves
// + validates the draft BEFORE the SMTP send, the sent reply inherits
// the draft's stored threading when
// no explicit replyToMessageId is given, and the draft row is deleted
// after the Sent row persists (best-effort: delivery + the Sent row are
// the committed contract; a failed cleanup leaves a stale draft the user
// can discard, never a failed send that would prompt a duplicate). The
// signature is appended by the compose UI (§2 row 20: "appended to the
// compose body"; S13 owns it) — the send stays a faithful sender.
import { randomUUID } from "node:crypto";

import { getDb } from "@bluevoid/db";
import {
  emailMessageService,
  type EmailMessage,
} from "@bluevoid/email-message";
import {
  email_messages,
  email_messages_to_files,
} from "@bluevoid/email-message/schema";
import {
  buildReplyHeaders,
  deriveThreadKey,
} from "@bluevoid/email-message/threading";
import { users } from "@bluevoid/user/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray } from "drizzle-orm";
import Logger from "js-logger";

import { resolveSendAttachments, type SendAttachmentRef } from "./attachments";
import { appendRawMessageToSentFolder } from "./imap/append";
import {
  buildRawMessage,
  resolveFromAddress,
  sendSmtpMessage,
  SmtpNotConfiguredError,
  type SmtpMessage,
} from "./smtp";

/**
 * Domain for generated Message-IDs when the From address carries none
 * (recorded — degenerate configs still get a well-formed, unique ID).
 */
const MESSAGE_ID_FALLBACK_DOMAIN = "bluevoid.local";

/**
 * A fresh `<uuid@domain>` Message-ID. The domain comes from the From
 * address (the part after the last `@`, angle-bracket safe) so replies
 * and threading stay domain-coherent; the fallback keeps degenerate
 * From values well-formed.
 */
export function generateMessageId(from: string): string {
  const match = /@([^\s>]+)/.exec(from);
  const domain = match?.[1] || MESSAGE_ID_FALLBACK_DOMAIN;
  return `<${randomUUID()}@${domain}>`;
}

export interface SendComposedEmailInput {
  currentUserId: string;
  credentialId: number;
  /** Validated addresses (zod boundary); joined ", " for header + column. */
  to: string[];
  subject: string;
  html?: string | null;
  text?: string | null;
  /** The email_messages row being answered — headers derive from it server-side. */
  replyToMessageId?: number | null;
  /**
   * S7 draft consumption (§4.4: "sending deletes the draft row"): the
   * Drafts row this send consumes. Resolved + validated BEFORE the SMTP
   * send (foreign/unknown/non-draft => NOT_FOUND, nothing sent); deleted
   * after the Sent row persists. When given WITHOUT replyToMessageId,
   * the sent reply inherits the draft's stored threading columns.
   */
  draftId?: number | null;
  /**
   * S8 compose attachments (plan §7 row S8, §2 row 3): references to
   * files rows already uploaded via /api/upload. Resolved by
   * ./attachments.ts under the download token gate BEFORE the SMTP
   * send (every denial leaves nothing sent); the resolved buffers ride
   * the transport and the resolved ids become the Sent row's join rows
   * (the getMessage attachment surface).
   */
  attachments?: SendAttachmentRef[];
}

/**
 * `email.send` — compose a message, send it over the credential's SMTP
 * transport, persist the Sent row (§3.2: `mailbox='Sent'`,
 * `client_user=<credential user>`, no uid, seen=true — a sent message
 * is read) and fire the best-effort IMAP APPEND. Returns the persisted
 * Sent row.
 */
export async function sendComposedEmail(
  input: SendComposedEmailInput,
): Promise<EmailMessage> {
  const {
    currentUserId,
    credentialId,
    to,
    subject,
    html,
    text,
    replyToMessageId,
    draftId,
    attachments,
  } = input;
  const db = getDb();

  // 1. Authorization: the credential must be assigned to the caller —
  //    the same lookup shape getImapAuth (./router.ts) walks, but NO
  //    protocol filter: sending rides the SMTP columns/env, not the
  //    IMAP transport (S2 decision 4: DB reads are protocol-agnostic).
  const user = await db.query.users.findFirst({
    where: eq(users.id, currentUserId),
    with: { emailCredentials: { with: { emailCredentials: true } } },
  });
  const credential = user?.emailCredentials
    .map((row) => row.emailCredentials)
    .find((row) => row.id === credentialId);
  if (!credential)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "emailCredentials not found",
    });

  // 1b. S8 attachment references (plan §7 row S8). Resolved BEFORE
  //     anything else can go out: the token capability check, the
  //     total-size cap and the byte reads all fail here — a denied or
  //     unreadable attachment leaves no message sent and no Sent row
  //     (recorded in ./attachments.ts). Empty/absent => null (the
  //     no-attachment send stays byte-identical to S6/S7).
  const resolvedAttachments = await resolveSendAttachments(attachments);

  // 2. Reply headers (S5 handoff rule) + S7 draft resolution. Both the
  //    reply target and the draft resolve under the caller's credential
  //    scoping — a foreign/unknown/non-draft id is NOT_FOUND, existence
  //    hidden (the S2 getMessage rule). The draft resolves BEFORE the
  //    SMTP send: an unresolvable draftId fails the send without a
  //    message going out, and without the draft row being touched.
  let inReplyTo: string | null = null;
  let references: string[] = [];
  const clientUsers =
    (replyToMessageId != null || draftId != null)
      ? await emailMessageService.getAccessibleClientUsers(currentUserId)
      : [];
  if (replyToMessageId !== undefined && replyToMessageId !== null) {
    const target =
      clientUsers.length === 0
        ? undefined
        : await db.query.email_messages.findFirst({
            where: and(
              eq(email_messages.id, replyToMessageId),
              inArray(email_messages.clientUser, clientUsers),
            ),
          });
    if (!target)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "emailMessage not found",
      });
    ({ inReplyTo, references } = buildReplyHeaders(target));
  }
  let draft: EmailMessage | undefined;
  if (draftId !== undefined && draftId !== null) {
    draft =
      clientUsers.length === 0
        ? undefined
        : await db.query.email_messages.findFirst({
            where: and(
              eq(email_messages.id, draftId),
              eq(email_messages.mailbox, "Drafts"),
              inArray(email_messages.clientUser, clientUsers),
            ),
          });
    if (!draft)
      throw new TRPCError({
        code: "NOT_FOUND",
        message: "emailMessage not found",
      });
    // §4.4 carry, other half: an explicit replyToMessageId wins;
    // otherwise the draft's stored threading columns (saved by
    // saveDraft's replyToMessageId) carry into the sent row.
    if (
      (replyToMessageId == null || replyToMessageId === undefined) &&
      (draft.inReplyTo !== null || draft.messageReferences !== null)
    ) {
      inReplyTo = draft.inReplyTo;
      references = (draft.messageReferences ?? "")
        .split(/\s+/)
        .filter(Boolean);
    }
  }

  // 3. Message identity + thread columns (S5 handoff: deriveThreadKey
  //    at send on the FINAL headers — the sent row gets its own
  //    Message-ID key (new message) or the first-reference key (reply)).
  const from = resolveFromAddress(credential);
  const toJoined = to.join(", ");
  const messageId = generateMessageId(from);
  const date = new Date();
  const message: SmtpMessage = {
    from,
    to: toJoined,
    subject,
    html,
    text,
    inReplyTo,
    references,
    messageId,
    date,
    // S8: the resolved wire buffers (descriptors in reference order).
    ...(resolvedAttachments ? { attachments: resolvedAttachments.attachments } : {}),
  };

  // 4. SMTP send FIRST (recorded above). Not-configured =>
  //    PRECONDITION_FAILED with the actionable message (§8 risk 3);
  //    delivery failures are sanitized for the client, detailed in the
  //    log (no credential material in tRPC errors).
  try {
    await sendSmtpMessage(credential, message);
  } catch (error) {
    if (error instanceof SmtpNotConfiguredError) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: error.message,
      });
    }
    Logger.error("[email] send failed:", error);
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Email could not be sent",
    });
  }

  // 5. The Sent row (§3.2). seen=true: a sent message is read. No uid /
  //    uid_validity — DB-side rows stay DB-only for server ops (S3's
  //    target rule).
  const [sent] = await db
    .insert(email_messages)
    .values({
      subject,
      from,
      to: toJoined,
      date,
      html: html ?? null,
      text: text ?? null,
      messageId,
      mailbox: "Sent",
      clientUser: credential.user ?? null,
      inReplyTo,
      messageReferences: references.length > 0 ? references.join(" ") : null,
      threadKey: deriveThreadKey({
        messageReferences: references,
        messageId,
        subject,
      }),
      seen: true,
      createdById: currentUserId,
    })
    .returning();
  if (!sent)
    throw new Error(
      `[email-send] Could not persist the Sent row for message ${messageId}`,
    );

  // 5a. S8 attachment join rows (plan §2 row 3: "sent attachments
  //     stored as files rows referenced by the sent email_messages
  //     row"; §7 row S8: "into sent-row join rows"). This is the whole
  //     persistence half of the stage: the S2 read API renders them
  //     (getMessageWithAttachments — the seeded quote-PDF's exact
  //     shape) and the list's hasAttachment is an EXISTS over this join.
  //     HARD insert (recorded): the Sent row + its joins are one logical
  //     record — an incomplete one would render the sent message without
  //     its attachments and invite a duplicate send; the failure window
  //     is exotic (same DB, adjacent statement, FKs already satisfied).
  //     Sequential, no transaction — the legacy shape (S6).
  if (resolvedAttachments) {
    await db.insert(email_messages_to_files).values(
      resolvedAttachments.fileIds.map((fileId) => ({
        emailMessageId: sent.id,
        fileId,
      })),
    );
  }

  // 5b. S7 draft consumption (§4.4: "sending deletes the draft row").
  //     Best-effort on purpose: delivery + the committed Sent row are
  //     the contract — a failed cleanup leaves a stale draft the user
  //     can discard, never a failed send that would prompt a duplicate.
  if (draft) {
    try {
      await emailMessageService.discardDraft(draft.id, clientUsers);
    } catch (error) {
      Logger.warn("[email] draft consumption failed:", error);
    }
  }

  // 6. Best-effort IMAP APPEND (§3.2: failure logged, never fails the
  //    send — the DB row + SMTP delivery are the contract). The raw
  //    build uses the SAME options (recorded in ./smtp.ts: boundaries
  //    may differ between the two builds, harmless for the server-side
  //    copy) — so the S8 attachments ride the APPEND copy too (the
  //    MailComposer MIME shape is proven in smtp.test.ts).
  try {
    const raw = await buildRawMessage(message);
    await appendRawMessageToSentFolder(credential, raw, date);
  } catch (error) {
    Logger.warn("[email] best-effort Sent APPEND failed:", error);
  }

  return sent;
}