// Ported from the legacy app (src/pages/api/upload.ts) — the multipart
// upload pipeline: formidable parsing, per-file metadata derivation
// (hash / token / filename, image dimensions via image-size) and the
// insert into the files table. The HTTP layer (session gate, JSON error
// shapes) lives in the route: apps/web/src/routes/api/upload.ts.
//
// Recorded deviations (stage E):
// - Legacy ran inside a Next API route and handed formidable the raw
//   `IncomingMessage`. TanStack Start server handlers only receive a
//   Web `Request`, so the route adapts the body via `Readable.fromWeb`
//   and attaches the request headers; formidable 2.x's `parse()` only
//   reads `req.headers` and the stream events (data/end/error/aborted)
//   plus pause/resume, which a Node Readable satisfies (verified
//   against the formidable 2.1.2 source, src/Formidable.js#parse).
//   Same formidable version as legacy (2.1.2).
// - `ensureUploadsDir()` runs before the first write so a fresh
//   checkout does not crash with ENOENT (legacy relied on a
//   deployment-created `uploads/` dir — same call as stage D's
//   ensureEmailDirs). The dir itself stays `./uploads/` relative to
//   the process CWD, exactly like legacy (and like the stage-D email
//   pipeline, so both write into the same place).
// - The legacy `console.log(session)` / `console.log(form)` debug lines
//   were dropped (same call as stage D).
// - The legacy HTTPError class is not ported: parse failures throw
//   UploadError below (carrying the legacy statusCode + derived error
//   NAME, e.g. 500 -> "InternalServerError") and the route reproduces
//   the `${name}: ${message}` JSON shape — same approach as stage D.
// - sharp / clamscan: the legacy upload route used NEITHER. sharp and
//   clamscan live in the email IMAP pipeline (ported in stage D behind
//   the ENABLE_CLAMAV gate). Image dimensions here come from image-size,
//   exactly like legacy. No AV gate is added to uploads: that would be
//   behavior legacy never had.
import { mkdirSync } from "node:fs";
import type { Readable } from "node:stream";
import formidable from "formidable";
import imageSize from "image-size";
import { getDb } from "@bluevoid/db";
import { files } from "./schema";
import { genRandomStringServerOnly } from "./utils";

/** The upload dir, relative to the process CWD — legacy `./uploads/`. */
export const uploadDir = "./uploads/";

export function ensureUploadsDir() {
  mkdirSync(uploadDir, { recursive: true });
}

/**
 * Error carrying the legacy HTTPError statusCode + derived error name
 * (401 -> "UnauthorizedError", 500 -> "InternalServerError", ...), so
 * the route can reproduce the legacy `${name}: ${message}` JSON message
 * without porting the HTTPError class itself.
 */
export class UploadError extends Error {
  statusCode: number;
  errorName: string;

  constructor(statusCode: number, errorName: string, message: string) {
    super(message);
    this.name = errorName;
    this.statusCode = statusCode;
    this.errorName = errorName;
  }
}

/**
 * Structural subset of `http.IncomingMessage` that formidable 2.x
 * actually consumes: the headers (for content-type/content-length) and
 * the stream interface (data/end/error/aborted events, pause/resume).
 */
export type FormidableRequest = Readable & {
  headers: Record<string, string | string[] | undefined>;
};

/**
 * Parse a multipart upload (field name `files`, multiples allowed) into
 * the files table and return the inserted rows.
 *
 * Faithful to the legacy route: only the field named `files` is read
 * (legacy destructured `files.files` — a hardcoded field name; the
 * ported EditableFiles UI appends under "files"), the per-file metadata
 * mapping is 1:1 (including the `UNKNOWN_<rand32>` fallback name for
 * files without an originalFilename and the `substring(0, -1)` -> ""
 * edge for names without a dot), and the rows go in with a single
 * insert ... returning (no audit columns set — legacy set none).
 */
export async function uploadFiles(req: FormidableRequest) {
  ensureUploadsDir();

  const form = new formidable.IncomingForm({
    multiples: true,
    uploadDir,
    maxFileSize: 2 * 1024 * 1024 * 1024, // 10Gb (legacy comment; value is 2 GiB)
    maxFieldsSize: 2 * 1024 * 1024 * 1024, // 10Gb (legacy comment; value is 2 GiB)
    maxFiles: 1024,
    // hashAlgorithm: "sha1",
  });

  const unpackedFiles = await new Promise<formidable.File | formidable.File[]>(
    (resolve, reject) => {
      form.parse(req as never, (err, _fields, parsed) => {
        if (err) {
          reject(new UploadError(500, "InternalServerError", err?.message));
          return;
        }
        const { files: unpacked } = parsed;
        if (unpacked === undefined) {
          reject(
            new UploadError(500, "InternalServerError", "Failed to upload file"),
          );
          return;
        }
        resolve(unpacked);
      });
    },
  );

  const fileArray = Array.isArray(unpackedFiles)
    ? unpackedFiles
    : [unpackedFiles];

  const newFiles = fileArray.map((file) => {
    const originalFilenameExtDot = file.originalFilename?.lastIndexOf(".") ?? -1;

    const extWithDot =
      originalFilenameExtDot !== -1
        ? file.originalFilename?.substring(originalFilenameExtDot) ?? ""
        : "";
    const fileName =
      file.originalFilename?.substring(0, originalFilenameExtDot) ??
      `UNKNOWN_${genRandomStringServerOnly(32)}`;
    const hash = genRandomStringServerOnly(10);
    let imgSize = null;
    try {
      imgSize = imageSize(file.filepath);
    } catch {}
    return {
      size: file.size,
      filepath: file.filepath,
      originalFilename: file.originalFilename,
      filename: `${fileName}_${hash}${extWithDot}`,
      newFilename: file.newFilename,
      mimetype: file.mimetype,
      width: imgSize?.width,
      height: imgSize?.height,
      hash,
      token: genRandomStringServerOnly(32),
    };
  });

  const db = getDb();
  const filesFromDb = await db.insert(files).values(newFiles).returning();
  return filesFromDb;
}