import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

import { Readable } from "node:stream"
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web"
import { UploadError, uploadFiles } from "@bluevoid/file"
import { getSessionFromHeaders } from "@/server/session"

/**
 * `/api/upload` — ported from the legacy Next API route
 * `src/pages/api/upload.ts`: multipart upload (field name `files`,
 * multiples allowed) into the files table, session-gated.
 *
 * Faithful details kept:
 * - 401 JSON for a missing session, 201 `{ status, statusCode, message,
 *   data }` on success and the 500 `UnknownError` fallback — same
 *   shapes as legacy (the legacy HTTPError names are reproduced via
 *   @bluevoid/file's UploadError instead of porting the class — stage D
 *   precedent).
 * - The formidable options (multiples, uploadDir, 2 GiB maxFileSize /
 *   maxFieldsSize, maxFiles 1024) and the per-file metadata derivation
 *   (hash, token, filename, image-size dimensions) live in
 *   @bluevoid/file's `uploadFiles` — legacy had them inline in the
 *   route; the file feature owns the files table, so it owns the
 *   pipeline that writes it.
 * - Only the field named `files` is read (legacy destructured
 *   `files.files` — a hardcoded field name). The ported EditableFiles
 *   UI appends under "files", so it works against this route as-is.
 *
 * Recorded deviations (stage E):
 * - The legacy 405 branch (non-POST) is unreachable: TanStack server
 *   routes only dispatch registered methods (non-POST gets a
 *   router-level 405).
 * - formidable 2.x parses a Node `IncomingMessage`; the Web Request
 *   body is adapted via `Readable.fromWeb` + an attached `headers`
 *   property (formidable only reads headers + stream events — see
 *   features/file/src/upload.ts). Same formidable version as legacy.
 * - The legacy `console.log(session)` / `console.log(form)` debug lines
 *   were dropped.
 * - sharp / clamscan: the legacy upload route used neither (they live
 *   in the email IMAP pipeline, ported in stage D behind the
 *   ENABLE_CLAMAV gate). Dimensions come from image-size, like legacy.
 */
export const Route = createFileRoute("/api/upload")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const session = await getSessionFromHeaders(request.headers)

          if (!session?.user) {
            return Response.json(
              {
                status: "error",
                statusCode: 401,
                message: "UnauthorizedError: Unauthenticated",
              },
              { status: 401 },
            )
          }

          if (!request.body) {
            throw new UploadError(
              500,
              "InternalServerError",
              "Failed to upload file",
            )
          }

          // Web Request -> what formidable 2.x consumes (see docblock).
          // The undici Request body is typed
          // `ReadableStream<Uint8Array<ArrayBuffer>>` while
          // node:stream's fromWeb wants the node:stream/web
          // `ReadableStream`; TS 5.7+ typed-array generics make the two
          // structurally incompatible in both directions (the
          // SharedArrayBuffer/ArrayBuffer variance — same family as the
          // stage-D Buffer note). The runtime contract is identical, so
          // cast through unknown.
          const stream = Readable.fromWeb(
            request.body as unknown as NodeWebReadableStream,
          ) as Readable & {
            headers: Record<string, string | string[] | undefined>
          }
          stream.headers = Object.fromEntries(request.headers)

          const data = await uploadFiles(stream)

          return Response.json(
            {
              status: "success",
              statusCode: 201,
              message: "Success: File uploaded successfully",
              data,
            },
            { status: 201 },
          )
        } catch (err) {
          console.log(err)
          if (err instanceof UploadError) {
            return Response.json(
              {
                status: "error",
                statusCode: err.statusCode,
                message: `${err.errorName}: ${err.message}`,
              },
              { status: err.statusCode },
            )
          }
          return Response.json(
            {
              status: "error",
              statusCode: 500,
              message: "UnknownError",
            },
            { status: 500 },
          )
        }
      },
    },
  },
})