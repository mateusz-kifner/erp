import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

/**
 * `/api/webhooks/penpot` — ported from the legacy Next API route
 * `src/pages/api/webhooks/penpot.ts`.
 *
 * Legacy context (the legacy file's own comments, kept as the record):
 * the handler was commented out entirely — "Webhooks in penpot seems to
 * not work 90% of time, webhook api is not usable in this state / hook
 * update-file is never triggered". What remains in the repo is a
 * commented-out generic test receiver that logged the request body and
 * answered 200 `{ ok: true }`.
 *
 * This port materializes exactly that commented-out receiver: log the
 * request body, answer 200 `{ ok: true }`.
 *
 * Recorded deviations / facts (stage E):
 * - Legacy had NO signature/validation behavior — no token, no HMAC,
 *   no shared secret; there was nothing to be faithful to, so the port
 *   adds none either (the endpoint stays an inert receiver, like the
 *   integration it belongs to).
 * - The receiver is registered for POST only (webhook convention);
 *   legacy was method-agnostic because it had no handler at all.
 *   Non-POST gets TanStack's router-level 405.
 * - The legacy handler logged the PARSED body (Next's body parser);
 *   the port logs the raw text — the closest equivalent without a
 *   body parser.
 * - `src/pages/api/webhooks/` holds no other webhook in the legacy
 *   app (only penpot.ts).
 */
export const Route = createFileRoute("/api/webhooks/penpot")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.text().catch(() => "")
        console.log(body)
        return Response.json({ ok: true })
      },
    },
  },
})