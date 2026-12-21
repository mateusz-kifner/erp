import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

import { createReadStream } from "node:fs"
import fsp from "node:fs/promises"
import path from "node:path"
import { Readable } from "node:stream"
import { eq } from "drizzle-orm"
import { getDb } from "@bluevoid/db"
import { files as filesSchema, uploadDir } from "@bluevoid/file"

/**
 * `/api/files/$fileName` — ported from the legacy Next API route
 * `src/pages/api/files/[fileName].ts`: serves an uploaded file by its
 * public `filename`, gated by the per-file `token`.
 *
 * Faithful details kept:
 * - Token gate: a file WITH a token requires an exact match, else 404
 *   (a wrong token gets the same "file not found" as a missing file —
 *   legacy never distinguishes them). Files with an empty token are
 *   public.
 * - NO session check: legacy had none (token-gated only) — recorded as
 *   legacy behavior, not a porting slip.
 * - `?download` present with an EMPTY value (legacy's
 *   `req.query.download === ""`; the FileListItem UI emits bare
 *   `?download`) switches to attachment headers with the
 *   encodeURIComponent'd original filename + octet-stream; otherwise
 *   the file is served inline with its stored mimetype.
 * - 404/500 JSON error shapes match legacy (the NotFoundError naming
 *   without porting the HTTPError class — stage D precedent).
 * - The bytes come from `./uploads/<newFilename>` (the on-disk name
 *   formidable wrote), looked up by the public `filename` column.
 *
 * Recorded deviations (stage E):
 * - The legacy 405 (non-GET) and 422 "cannot be processed" param
 *   checks are unreachable: TanStack server routes only dispatch
 *   registered methods and route params are typed single strings.
 * - The legacy download branch's try/catch around `createReadStream`
 *   was unreachable (createReadStream does not throw on a missing
 *   file — it emits 'error' later, producing a broken response). The
 *   port stats the file first, so a missing file 404s in BOTH branches
 *   (the view branch's readFile catch was already reachable like
 *   this). Observable behavior for existing files is unchanged.
 * - The download body streams via `Readable.toWeb(createReadStream(...))`
 *   instead of `pipe(res)` — same bytes, backpressure handled by the
 *   platform; the view branch reads the whole file like legacy.
 */
export const Route = createFileRoute("/api/files/$fileName")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        try {
          const { fileName } = params
          const { searchParams } = new URL(request.url)
          const token = searchParams.get("token")
          const download = searchParams.get("download") === ""

          const db = getDb()
          const file = await db.query.files.findFirst({
            where: eq(filesSchema.filename, fileName),
          })
          if (!file) {
            return notFound()
          }

          // Check if correct token was provided, public resources have
          // empty token (legacy wrote `(file.token ?? "") !== (token ??
          // "")` — inside the `!!file.token` guard the left `??` is a
          // no-op, dropped for the lint rule; same behavior)
          if (!!file.token && file.token !== (token ?? "")) {
            return notFound()
          }

          // Legacy built `./uploads/${file.newFilename}` — a row without
          // the on-disk name could only 404 there, same here.
          if (!file.newFilename) {
            return notFound()
          }
          const absolutePath = path.resolve(uploadDir, file.newFilename)

          if (download) {
            // Download headers
            try {
              await fsp.stat(absolutePath)
            } catch {
              return notFound()
            }
            const fileStream = createReadStream(absolutePath)
            return new Response(
              Readable.toWeb(fileStream) as ReadableStream<Uint8Array>,
              {
                headers: {
                  "Content-Disposition": `attachment; filename="${encodeURIComponent(file.originalFilename ?? "")}"`,
                  "Content-Type": "application/octet-stream",
                },
              },
            )
          }

          // View headers
          let imageData: Buffer
          try {
            imageData = await fsp.readFile(absolutePath)
          } catch {
            return notFound()
          }

          return new Response(new Uint8Array(imageData), {
            headers: {
              "Content-Type": file.mimetype ?? "application/octet-stream",
            },
          })
        } catch (err) {
          console.log(err)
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

function notFound() {
  return Response.json(
    {
      status: "error",
      statusCode: 404,
      message: "NotFoundError: File not found",
    },
    { status: 404 },
  )
}