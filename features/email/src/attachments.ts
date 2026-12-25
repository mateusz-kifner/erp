// Step 6.4 stage S8 (docs/step6-email-modernization-plan.md §7 row S8:
// "wire `files` rows into send (S6) + into sent-row join rows"; §2 row 3:
// "Reuses /api/upload + files table as-is; sent attachments stored as
// `files` rows referenced by the sent `email_messages` row"; §4.4:
// "attachments (upload via POST /api/upload, chips with size + remove)").
//
// The compose payload references already-uploaded files by id; this
// module resolves those references into the buffers the transport
// carries (SmtpMessage.attachments — S6 shipped attachment-ready) and
// the file ids the Sent row's join rows reference. The upload pipeline
// itself is untouched (features/file — /api/upload); the download
// serving stays the existing token-gated /api/files/$fileName route.
//
// SECURITY (recorded decision — the plan names no send-side gate):
// every reference is checked against the file row's `token`, the SAME
// capability gate the /api/files download route uses (§1.3/§4.4 — the
// plan's only file-access security rule). Rationale: file ids are
// serial integers; without the check any employee could enumerate ids
// and mail ANY file row (order documents, invoices, other users'
// uploads) to an arbitrary external address — strictly weaker than the
// download gate. Every legitimate flow already carries the token: the
// upload response returns it, getMessage's attachment rows return it,
// and the download links embed it. Unknown ids and token mismatches
// produce the SAME NOT_FOUND (the S2 existence-hiding rule).
//
// LIMITS (recorded — the plan specifies none; best judgment):
// - count: capped at the zod boundary (MAX_SEND_ATTACHMENTS in
//   ./validator.ts — mirrors MAX_TO_ADDRESSES in the same schema);
// - total size: the summed `files.size` (written by the upload
//   pipeline from formidable — authoritative, so the check needs no
//   disk read) is capped at MAX_TOTAL_ATTACHMENT_SIZE below. The cap exists
//   because BOTH builds hold the message in memory (nodemailer's
//   sendMail buffers each attachment; MailComposer.compile().build()
//   returns the whole raw message as one Buffer) — and because major
//   receivers reject more anyway (Gmail's 25 MB per-message limit).
//
// The IMPORT side (received attachments) is NOT this module: received
// attachments arrive through the IMAP pipeline (imap/transfer.ts —
// parse → bytes to ./uploads/ → files rows → join rows, ClamAV-gated),
// which S9's sync engine reuses unchanged (§6.1 step 3). Sent
// attachments ride the join rows this module's output feeds, so the
// S2 read API (getMessageWithAttachments — attachment file rows incl.
// mimetype/width/height) renders BOTH sides identically: the sent
// image-attachment previews are the existing files-row + inline
// /api/files shape reused as-is (§7 row S8's "image preview reuse").
import path from "node:path";

import { getDb } from "@bluevoid/db";
import { uploadDir } from "@bluevoid/file";
import { files } from "@bluevoid/file/schema";
import { TRPCError } from "@trpc/server";
import { inArray } from "drizzle-orm";
import fsp from "node:fs/promises";
import Logger from "js-logger";
import type { SendMailOptions } from "nodemailer";

import type { SendAttachmentRef } from "./validator";

// The payload's reference shape is the zod boundary's own type
// (validator.ts — the single source of truth); re-exported here so the
// attachment surface reads as one module.
export type { SendAttachmentRef };

/** The resolved send attachments: wire buffers + join-row ids. */
export interface ResolvedSendAttachments {
  /** Nodemailer descriptors, in reference order (deduped). */
  attachments: NonNullable<SendMailOptions["attachments"]>;
  /** The deduped `files` ids — the Sent row's join references. */
  fileIds: number[];
}

/**
 * Total-size cap — 25 MiB (recorded: Gmail's per-message limit, the
 * de-facto email standard; the in-memory build constraint above).
 * Enforced against the summed `files.size` column BEFORE any disk
 * read, so an oversized reference fails with a typed denial without
 * touching the bytes.
 */
export const MAX_TOTAL_ATTACHMENT_SIZE = 25 * 1024 * 1024;

/**
 * Collapse duplicate fileIds (first occurrence wins, order kept — the
 * S3 bulkAction "duplicates collapse" precedent). Two references to
 * one file are ONE attachment on the wire and ONE join row.
 */
export function dedupeAttachmentRefs(
  refs: readonly SendAttachmentRef[],
): SendAttachmentRef[] {
  const seen = new Set<number>();
  const deduped: SendAttachmentRef[] = [];
  for (const ref of refs) {
    if (seen.has(ref.fileId)) continue;
    seen.add(ref.fileId);
    deduped.push(ref);
  }
  return deduped;
}

/**
 * The total-size cap check (recorded above). Negative sizes (the seed's
 * edge fixture) count as zero — they can never discount the total.
 * Throws the typed denial (PAYLOAD_TOO_LARGE — a client-recoverable
 * payload problem, distinct from the NOT_FOUND capability denial).
 */
export function checkTotalAttachmentSize(rows: readonly FileRow[]): void {
  const total = rows.reduce(
    (sum, row) => sum + (row.size > 0 ? row.size : 0),
    0,
  );
  if (total > MAX_TOTAL_ATTACHMENT_SIZE) {
    throw new TRPCError({
      code: "PAYLOAD_TOO_LARGE",
      message: `Attachments exceed the ${MAX_TOTAL_ATTACHMENT_SIZE}-byte total limit`,
    });
  }
}

/** The `files` row shape this module reads (the table's select type). */
export type FileRow = typeof files.$inferSelect;

/**
 * The nodemailer descriptor for one resolved row (recorded): the
 * filename is the user-facing original name (fallbacks: the public
 * hashed filename, then a generic one — nodemailer handles the MIME
 * encoding of non-ASCII names); the content type is the stored
 * mimetype (the upload pipeline's image-size-derived width/height ride
 * the files row itself, not the descriptor — the read API renders the
 * previews from it).
 */
export function attachmentDescriptor(
  row: FileRow,
  content: Buffer,
): NonNullable<SendMailOptions["attachments"]>[number] {
  return {
    filename: row.originalFilename ?? row.filename ?? "attachment",
    content,
    contentType: row.mimetype ?? "application/octet-stream",
  };
}

/**
 * Resolve the send payload's attachment references: dedupe => load the
 * `files` rows => token capability check (unknown/mismatch => NOT_FOUND,
 * existence hidden) => total-size cap => read the bytes from
 * `./uploads/<newFilename>` (the /api/files route's exact resolution).
 *
 * Ordering (recorded): EVERY failure here happens BEFORE the SMTP send
 * (send.ts calls this first) — a denied or unreadable attachment leaves
 * no message sent and no Sent row. An unreadable file (row exists, bytes
 * gone — the seed fixtures' shape, or manual deletion) is a server-state
 * fault: logged in detail, mapped to the sanitized INTERNAL_SERVER_ERROR
 * (the S6 delivery-failure shape — no raw error text to the client).
 *
 * Returns null for an empty/absent reference list (the no-attachment
 * send stays byte-identical to S6/S7).
 */
export async function resolveSendAttachments(
  refs: SendAttachmentRef[] | undefined,
): Promise<ResolvedSendAttachments | null> {
  if (refs === undefined || refs.length === 0) return null;

  const deduped = dedupeAttachmentRefs(refs);
  const db = getDb();
  const rows = await db
    .select()
    .from(files)
    .where(inArray(files.id, deduped.map((ref) => ref.fileId)));

  // Existence hiding (the S2 getMessage rule): an unknown id and a
  // token mismatch are indistinguishable — same code, same message.
  const resolved: FileRow[] = [];
  for (const ref of deduped) {
    const row = rows.find((candidate) => candidate.id === ref.fileId);
    if (!row || (row.token ?? "") !== (ref.token ?? "")) {
      throw new TRPCError({ code: "NOT_FOUND", message: "file not found" });
    }
    resolved.push(row);
  }

  checkTotalAttachmentSize(resolved);

  const attachments: NonNullable<SendMailOptions["attachments"]> = [];
  for (const row of resolved) {
    let content: Buffer;
    try {
      // The /api/files route's byte resolution, verbatim: the on-disk
      // name under ./uploads/, NOT the filepath column (which is
      // formidable's write path — same target in practice, but the
      // download route's shape is the precedent).
      if (!row.newFilename) throw new Error("files row carries no newFilename");
      content = await fsp.readFile(path.resolve(uploadDir, row.newFilename));
    } catch (error) {
      Logger.error(
        `[email] attachment bytes unreadable for files id ${row.id}:`,
        error,
      );
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Email could not be sent",
      });
    }
    attachments.push(attachmentDescriptor(row, content));
  }

  return { attachments, fileIds: resolved.map((row) => row.id) };
}