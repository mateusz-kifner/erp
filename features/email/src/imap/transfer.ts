// Ported from the legacy app
// (src/server/api/email/imap/transfer.ts) — the manual "sync" trigger:
// it downloads one message by UID, parses it with mailparser and stores
// it (plus its attachments) in the database so orders can reference it.
//
// Recorded deviations (stage D):
// - `db` -> lazy `getDb()` (repo convention; no import-time connection).
// - `env.ENABLE_CLAMAV` -> `isClamEnabled()` (see ./config.ts).
// - `genRandomStringServerOnly` from the feature's own ./utils.
// - `ensureEmailDirs()` runs before the first attachment write (legacy
//   relied on a deployment-created `uploads/` dir).
// - The legacy `console.log(attachments)` / `console.log(attachmentsRelation)`
//   debug lines are kept (faithful port).
//
// Step 6.4 S9 (docs/step6-email-modernization-plan.md §6.1 step 3) made
// this the sync engine's per-message worker: the insert now carries
// `seen` (from the message's \Seen flag — caller-pre-fetched by the
// engine, else fetched here) and `uidValidity` (the SELECT response
// code — S3's guard fails safe on rows without it), a unique-conflict
// catch re-reads the winning row (plan §3.1: the unique partial index
// closes the read-then-insert race), and `externalConnection` lets the
// engine reuse ONE connection for a whole sync run instead of the
// legacy connect/logout-per-call lifecycle.
import fs from "node:fs";
import path from "node:path";
import { files as filesSchema } from "@bluevoid/file/schema";
import { getDb } from "@bluevoid/db";
import {
  email_messages,
  email_messages_to_files,
} from "@bluevoid/email-message/schema";
import { deriveThreadKey } from "@bluevoid/email-message/threading";
import { genRandomStringServerOnly } from "../utils";
import NodeClam from "clamscan";
import { and, eq } from "drizzle-orm";
import fsp from "node:fs/promises";
import imageSize from "image-size";
import type { FetchMessageObject, ImapFlow } from "imapflow";
import Logger from "js-logger";
import { simpleParser } from "mailparser";
import { ensureEmailDirs, isClamEnabled } from "./config";
import { uploadDir } from "./config";
import {
  bufferToReadable,
  resolveEmailCacheFileName,
  toUidValidity,
  writeStreamAsync,
} from "./utils";

/**
 * Step 6.4 S9 (plan §6.1 step 3): the sync engine reuses this transfer
 * per new uid over ONE connection, and pre-fetches the `\Seen` flag
 * (so the insert carries it); both are opt-in — the legacy per-call
 * callers (router `downloadByUid`, the "attach to order" ERP hook)
 * keep the exact legacy lifecycle (connect … logout) and the transfer
 * fetches FLAGS itself.
 */
export interface TransferEmailOptions {
  /**
   * The caller owns the connection lifecycle: skip `connect()` and
   * `logout()` — the client arrives connected and authenticated (the
   * sync engine connects once per run and logs out in its own finally).
   */
  externalConnection?: boolean;
  /**
   * Pre-fetched `\Seen` state for the uid. When omitted, the transfer
   * fetches the message's FLAGS itself (`fetchMessageSeenFlag`).
   */
  seen?: boolean;
}

/**
 * The `\Seen` flag of one message, by UID (a FLAGS-only FETCH). A
 * message that cannot be read (vanished between the UID SEARCH and the
 * FETCH, or a server that will not answer) reads as NOT seen — the
 * BODY[] download that follows decides whether the message exists at
 * all, so a FLAGS hiccup never fabricates or loses read state on its
 * own.
 */
export async function fetchMessageSeenFlag(
  client: ImapFlow,
  uid: string | number,
): Promise<boolean> {
  try {
    // fetchOne declares FetchMessageObject but resolves false/undefined
    // when no such message exists (lib/imap-flow.js); the false degrades
    // through the optional chain like undefined (property access on a
    // boolean primitive yields undefined — never a throw).
    const message = (await client.fetchOne(
      String(uid),
      { flags: true },
      { uid: true },
    )) as FetchMessageObject | undefined;
    return Boolean(message?.flags?.has("\\Seen"));
  } catch (error) {
    Logger.warn(
      `email transfer: FLAGS fetch failed for uid ${uid}:`,
      error,
    );
    return false;
  }
}

export async function transferEmailToDbByUId(
  client: ImapFlow,
  uid: string,
  mailbox = "INBOX",
  options: TransferEmailOptions = {},
) {
  const { externalConnection = false, seen: seenOverride } = options;
  try {
    if (!externalConnection) await client.connect();
    const mailboxStatus = await client.mailboxOpen(mailbox);

    if (!client.authenticated)
      throw new Error("Email server authentication failed");

    const auth = (
      client as unknown as {
        options: {
          auth: {
            user: string;
            pass?: string;
            accessToken?: string;
          };
        };
      }
    ).options.auth;

    if (!auth.user) {
      throw new Error("User was not attached to imapFlow Client");
    }

    // Step 6.4 S9 (plan §3.1/§6.1 step 3): the two columns every
    // transferred row now carries — `uidValidity` from the SELECT
    // response code (S3's guard fails safe on rows without it: they
    // stay DB-only for server ops BY DESIGN until a sync stamps the
    // mailbox generation), and `seen` from the message's \Seen flag
    // (caller-pre-fetched by the sync engine, else fetched here).
    const uidValidity = mailboxStatus
      ? toUidValidity((mailboxStatus as { uidValidity?: unknown }).uidValidity)
      : null;
    const seen = seenOverride ?? (await fetchMessageSeenFlag(client, uid));

    const db = getDb();
    const alreadyTransferred = await db.query.email_messages.findFirst({
      where: and(
        eq(email_messages.messageUid, Number.parseInt(uid)),
        eq(email_messages.clientUser, auth.user),
        eq(email_messages.mailbox, mailbox),
      ),
      with: { attachments: { with: { files: true } }, messageFile: true },
    });

    if (alreadyTransferred !== undefined) {
      return {
        ...alreadyTransferred,
        attachments: alreadyTransferred.attachments.map((v) => v.files),
      };
    }

    const { outputFilePath } = resolveEmailCacheFileName(auth, uid);
    ensureEmailDirs();

    try {
      await fsp.access(outputFilePath);
      Logger.info(`Email with ID ${uid} found in cache`);
    } catch {
      Logger.info(`Email with ID ${uid} not found in cache, downloading`);
      const emailStream = await client.download(uid, undefined, {
        uid: true,
      });

      if (!emailStream)
        throw new Error(`Email with ID ${uid} not found on server`);

      await writeStreamAsync(outputFilePath, emailStream.content);
    }

    const emailFileStream = fs.createReadStream(outputFilePath);
    const parsed = await simpleParser(emailFileStream);

    if (!parsed) {
      throw new Error("Email not found.");
    }

    if (parsed.headerLines[0]?.key.startsWith("[clamav deleted]"))
      throw new Error("Virus detected");

    const absolutePath = path.resolve(uploadDir);

    const newFiles = parsed.attachments.map(async (attachment) => {
      if (isClamEnabled()) {
        const clamscan = await new NodeClam().init({});
        const scanResult = await clamscan.scanStream(
          bufferToReadable(attachment.content),
        );
        if (scanResult.isInfected) throw new Error("Virus detected");
      }
      const scrambledFileName = genRandomStringServerOnly(25);
      const filePath = `${absolutePath}/${scrambledFileName}`;
      await fsp.writeFile(filePath, attachment.content);
      const originalFilenameExtDot = attachment.filename?.lastIndexOf(".");
      const extWithDot =
        originalFilenameExtDot !== undefined
          ? attachment.filename?.substring(originalFilenameExtDot)
          : "";
      const fileName = attachment.filename?.substring(
        0,
        originalFilenameExtDot,
      );
      const hash = genRandomStringServerOnly(10);
      let imgSize = null;
      try {
        imgSize = imageSize(filePath);
      } catch {}
      return {
        size: attachment.size,
        filepath: filePath,
        originalFilename: attachment.filename,
        filename: `${fileName}_${hash}${extWithDot}`,
        newFilename: scrambledFileName,
        mimetype: attachment.contentType,
        width: imgSize?.width,
        height: imgSize?.height,
        hash,
        token: genRandomStringServerOnly(32),
      };
    });

    type ResolvedFile = {
      size: number;
      filepath: string;
      originalFilename: string | undefined;
      filename: string;
      newFilename: string;
      mimetype: string;
      width: number | undefined;
      height: number | undefined;
      hash: string;
      token: string;
    };
    const resolvedFiles: ResolvedFile[] = (await Promise.allSettled(newFiles))
      .filter(
        (val): val is PromiseFulfilledResult<ResolvedFile> =>
          val.status === "fulfilled",
      )
      .map((val) => val.value);

    let newMail: typeof email_messages.$inferSelect | undefined;
    try {
      [newMail] = await db
        .insert(email_messages)
        .values({
          to: Array.isArray(parsed.to)
            ? parsed.to.map((v) => v.text).reduce((p, n) => `${p}, ${n}`, "")
            : parsed.to?.text,
          from: parsed.from?.text,
          subject: parsed.subject,
          date: parsed.date,
          html: parsed.html ? parsed.html : null,
          mailbox,
          text: parsed.text,
          textAsHtml: parsed.textAsHtml,
          messageUid: Number.parseInt(uid),
          headerLines: parsed.headerLines.map((val) => val.line),
          clientUser: auth.user,
          messageId: parsed.messageId,
          // Step 6.4 S2 (plan §3.1): the threading columns, computed
          // here so every transferred row is groupable by the S2 read
          // API (S5's thread view inherits). mailparser yields
          // References as string[] | string; the column stores the
          // space-joined chain.
          inReplyTo: parsed.inReplyTo ?? null,
          messageReferences: Array.isArray(parsed.references)
            ? parsed.references.join(" ") || null
            : (parsed.references ?? null),
          threadKey: deriveThreadKey({
            messageReferences: parsed.references,
            messageId: parsed.messageId,
            subject: parsed.subject,
          }),
          // Step 6.4 S9 (plan §3.1/§6.1 step 3): read state + the
          // mailbox-generation guard, computed above.
          seen,
          uidValidity,
          // attachments: { create: resolvedFiles },
        })
        .returning();
    } catch (error) {
      // Plan §3.1: the unique partial index (client_user, mailbox,
      // message_uid) makes sync idempotency a DB invariant — it closes
      // the read-then-insert race the guard above cannot (a concurrent
      // downloadByUid/sync inserting the same uid between the SELECT
      // and the INSERT). On conflict, re-read the winning row instead
      // of failing the run.
      if ((error as { code?: string }).code !== "23505") throw error;
      const winner = await db.query.email_messages.findFirst({
        where: and(
          eq(email_messages.messageUid, Number.parseInt(uid)),
          eq(email_messages.clientUser, auth.user),
          eq(email_messages.mailbox, mailbox),
        ),
        with: { attachments: { with: { files: true } } },
      });
      if (winner === undefined) throw error;
      return {
        ...winner,
        attachments: winner.attachments.map((v) => v.files),
      };
    }
    if (newMail === undefined) throw new Error("email failed to be created");
    // S9: a message WITHOUT attachments is the common case for a synced
    // mailbox — drizzle's values([]) throws, so skip the (empty) inserts.
    // Latent bug inherited from the legacy transfer path, surfaced by
    // the S9 engine tests' plain-text fixture messages.
    const attachments =
      resolvedFiles.length === 0
        ? []
        : await db.insert(filesSchema).values(resolvedFiles).returning();
    if (attachments.length > 0) {
      const attachmentsRelation = await db
        .insert(email_messages_to_files)
        .values(
          attachments.map((val) => ({
            emailMessageId: newMail.id,
            fileId: val.id,
          })),
        )
        .returning();
      console.log(attachmentsRelation);
    }

    return { ...newMail, attachments };
  } catch (error) {
    console.error("Error fetching email attachment:", error);
    throw new Error("Failed to fetch email attachment.");
  } finally {
    // S9: the sync engine owns its connection (externalConnection) and
    // logs out once for the whole run; legacy per-call callers keep the
    // legacy logout-here lifecycle.
    if (!externalConnection) await client.logout();
  }
}