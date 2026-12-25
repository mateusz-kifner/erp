// Ported 1:1 from the legacy app
// (src/server/api/email/imap/utils.ts).
import { createHash } from "node:crypto";
import fs from "node:fs";
import { Readable, type Stream } from "node:stream";
import { mailDir } from "./config";

export async function writeStreamAsync(outputFilePath: string, stream: Stream) {
  return new Promise<void>((resolve, reject) => {
    const writeStream = fs.createWriteStream(outputFilePath);

    stream.pipe(writeStream);

    stream.on("end", () => {
      writeStream.end();
    });

    writeStream.on("finish", () => {
      resolve();
    });

    writeStream.on("error", (writeError) => {
      console.error("Error saving stream:", writeError);
      reject(writeError);
    });
  });
}

export function resolveEmailCacheFileName(
  auth: { user: string; pass?: string; accessToken?: string },
  uid: string,
) {
  if (auth.user.indexOf("•") !== -1)
    throw new Error("Forbidden characters in user");

  const hashString = auth.pass ?? auth.accessToken;
  if (hashString === undefined)
    throw new Error("Cannot generate hash, password or accessToken not found");

  const hash = createHash("md5")
    .update(hashString)
    .digest("hex")
    .substring(0, 12);

  const outputFileName = `email•${auth.user}•${uid}•${hash}.eml`;
  const outputFilePath = `${mailDir}${outputFileName}`;
  return { outputFileName, outputFilePath };
}

export function bufferToReadable(buffer: Buffer) {
  const readable = new Readable();
  readable.push(buffer);
  readable.push(null); // Mark the end of the stream
  return readable;
}

/**
 * Step 6.4 S9 (plan §3.1): coerce an IMAP UIDVALIDITY value into the
 * stored integer form. imapflow yields a bigint from the SELECT/STATUS
 * `[UIDVALIDITY N]` response code — or `false`/`undefined` when the
 * server does not report it (S3's guard treats a missing validity as
 * untrusted and fails safe; the same coercion serves here: unreported
 * validity stores as NULL, leaving the row DB-only for server ops by
 * design).
 */
export function toUidValidity(value: unknown): number | null {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}