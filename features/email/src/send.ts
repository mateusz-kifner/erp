// Step 6.4 stage S6 (docs/step6-email-modernization-plan.md §7 row S6,
// §3.2 Sent semantics, §4.4 compose): the send pipeline behind the
// `email.send` procedure.
//
// Order of operations (recorded): authorize the credential => derive
// the threading headers (S5 handoff rule) => generate the Message-ID +
// thread_key via the shared threading module => SMTP send FIRST =>
// persist the Sent row => best-effort IMAP APPEND. SMTP goes first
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
// Scope boundaries (recorded): attachments-by-file-id are S8 (§7 row
// S8 — "wire `files` rows into send"); the transport carries attachments
// from day one (./smtp.ts) and the input accepts them, but the procedure
// does not expose attachment input yet. Draft consumption ("send deletes
// the draft row", §4.4) is S7's (§7 row S7 — draft procedures land
// there). The signature is appended by the compose UI (§2 row 20:
// "appended to the compose body"; S13 owns it) — the send stays a
// faithful sender.
import { randomUUID } from "node:crypto";

import { getDb } from "@bluevoid/db";
import {
  emailMessageService,
  type EmailMessage,
} from "@bluevoid/email-message";
import { email_messages } from "@bluevoid/email-message/schema";
import { deriveThreadKey } from "@bluevoid/email-message/threading";
import { users } from "@bluevoid/user/schema";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray } from "drizzle-orm";
import Logger from "js-logger";
import type { SendMailOptions } from "nodemailer";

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

/** The target-row slice buildReplyHeaders needs. */
export interface ReplyTargetHeaders {
  messageId: string | null;
  messageReferences: string | null;
}

/**
 * The reply threading headers, per the S5 handoff rule: References =
 * the target's chain + the target's own Message-ID (oldest first,
 * deduplicated — a malformed target whose chain already carries its own
 * ID does not get it twice); In-Reply-To = the target's Message-ID. A
 * target WITHOUT a Message-ID contributes no In-Reply-To and keeps only
 * its chain (recorded — the thread then groups via the chain or falls
 * back to the subject key downstream).
 */
export function buildReplyHeaders(target: ReplyTargetHeaders): {
  inReplyTo: string | null;
  references: string[];
} {
  const chain = (target.messageReferences ?? "").split(/\s+/).filter(Boolean);
  const references = [...chain];
  const own = target.messageId;
  if (own && !references.includes(own)) references.push(own);
  return { inReplyTo: own ?? null, references };
}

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
  /** S8 wires `files` rows into these buffers; carried by the transport already. */
  attachments?: NonNullable<SendMailOptions["attachments"]>;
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

  // 2. Reply headers (S5 handoff rule). The target resolves under the
  //    caller's credential scoping — a foreign/unknown target is
  //    NOT_FOUND, existence hidden (the S2 getMessage rule).
  let inReplyTo: string | null = null;
  let references: string[] = [];
  if (replyToMessageId !== undefined && replyToMessageId !== null) {
    const clientUsers = await emailMessageService.getAccessibleClientUsers(
      currentUserId,
    );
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
    ...(attachments ? { attachments } : {}),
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

  // 6. Best-effort IMAP APPEND (§3.2: failure logged, never fails the
  //    send — the DB row + SMTP delivery are the contract). The raw
  //    build uses the SAME options (recorded in ./smtp.ts: boundaries
  //    may differ between the two builds, harmless for the server-side
  //    copy).
  try {
    const raw = await buildRawMessage(message);
    await appendRawMessageToSentFolder(credential, raw, date);
  } catch (error) {
    Logger.warn("[email] best-effort Sent APPEND failed:", error);
  }

  return sent;
}