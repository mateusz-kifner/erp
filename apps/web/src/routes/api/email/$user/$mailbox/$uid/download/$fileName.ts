import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

import IMAPService from "@bluevoid/email/imap"
import { getDb } from "@bluevoid/db"
import { getSessionFromHeaders } from "@/server/session"
import { ImapFlow } from "imapflow"
import Logger from "js-logger"

/**
 * `/api/email/$user/$mailbox/$uid/download/$fileName` — ported from the
 * legacy Next API route
 * `src/pages/api/email/[user]/[mailbox]/[uid]/download/[fileName].ts`:
 * streams one email attachment (downloaded live over IMAP) to an
 * authenticated browser session.
 *
 * Faithful details kept:
 * - The credential is looked up by the URL `user` segment matched
 *   against the credential's own `user` field (NOT against the session
 *   user) — exactly like legacy: any signed-in user can fetch an
 *   attachment whose URL they know. Legacy behavior, recorded here so
 *   it is not mistaken for a porting slip.
 * - Response headers and the JSON error shapes match legacy.
 *
 * Recorded deviations (stage D):
 * - The legacy 405 branch is unreachable: TanStack server routes only
 *   dispatch registered methods (non-GET gets a router-level 405).
 * - The legacy 422 "cannot be processed" param checks are unreachable:
 *   the route params are typed single strings (Next handed `req.query`
 *   raw strings/arrays).
 * - The 401 JSON message keeps the legacy HTTPError naming
 *   (`UnauthorizedError: Unauthenticated`) without porting the
 *   HTTPError class itself.
 * - The body is `new Response(attachment.content)` (a Buffer — the same
 *   bytes the legacy `Readable.from(buffer)` piped).
 * - The legacy `console.log(req.query)` debug line was dropped.
 */
export const Route = createFileRoute(
  "/api/email/$user/$mailbox/$uid/download/$fileName",
)({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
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

          const { fileName, user, mailbox, uid } = params

          const currentUserId = session.user.id
          const db = getDb()
          const result = await db.query.users.findFirst({
            where: (users, { eq }) => eq(users.id, currentUserId),
            with: { emailCredentials: { with: { emailCredentials: true } } },
          })

          const auth = result?.emailCredentials
            .map((val) => val.emailCredentials)
            .find((val) => val.user === user && val.protocol === "imap")

          if (!auth) throw new Error("emailCredentials not found")

          // (the legacy `port ?? 993` fallback is unreachable: the port
          // column is NOT NULL with a DB default; the other columns are
          // nullable-with-default, so their legacy fallbacks stay)
          const client = new ImapFlow({
            host: auth.host ?? "",
            port: auth.port,
            auth: {
              user: auth.user ?? "",
              pass: auth.password ?? "",
            },
            secure: auth.secure ?? true,
            logger: Logger,
          })

          const attachment = await IMAPService.downloadEmailAttachment(
            client,
            uid,
            mailbox,
            fileName,
          )

          // Legacy piped `Readable.from(attachment.content)` into the
          // response; the same bytes go out as a plain Uint8Array (the
          // copy also satisfies the BodyInit union — Buffer's variance
          // fails TS 5.9's structural check, see the stage-D report).
          return new Response(new Uint8Array(attachment.content), {
            headers: {
              "Content-Disposition": `attachment; filename="${encodeURIComponent(attachment.filename ?? "")}"`,
              "Content-Type": "application/octet-stream",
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