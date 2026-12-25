import { publicProcedure, router } from "@/server/trpc"
import { addressRouter } from "@bluevoid/address"
import { adminRouter } from "@bluevoid/admin"
import { chatRouter } from "@bluevoid/chat"
import { customerRouter } from "@bluevoid/customer"
import {
  emailRouter,
  getAccessToken as getGoogleAccessToken,
  isGoogleOAuthEnabled,
  registerEmailMessageImapServerOps,
  registerSmtpAccessTokenProvider,
} from "@bluevoid/email"
import { emailMessageRouter } from "@bluevoid/email-message"
import { expenseRouter } from "@bluevoid/expense"
import { fileRouter } from "@bluevoid/file"
import { globalPropertyRouter } from "@bluevoid/global-property"
import { orderRouter } from "@bluevoid/order"
import { productRouter } from "@bluevoid/product"
import { searchRouter } from "@bluevoid/search"
import { settingsRouter } from "@bluevoid/settings"
import { sessionRouter, userRouter } from "@bluevoid/user"
import { spreadsheetRouter } from "@bluevoid/spreadsheet"

/**
 * Root router aggregation point.
 *
 * Feature packages (features/<feature>) own their routers and expose
 * them from their package index; this file is the single place where
 * they get mounted, mirroring the legacy `src/server/api/root.ts`.
 *
 * Mount names match the legacy root router exactly (camelCase:
 * `globalProperty`, ...). All 15 legacy-mounted routers are now mounted; the verification pass added the last one, `search`
 * (deferred by Stage A together with the not-yet-ported Header chrome). Stage D mounted
 * `email` (the IMAP router), `emailMessage` (fetched messages) and
 * `settings` — the settings mount carries ONLY the mail-credential
 * management procedures the legacy settings router held over email's
 * tables; the settings pages and the rest of the settings domain land
 * with the settings stage (recorded in features/settings/src/router.ts,
 * incl. the skipped `randomNumber` WebSocket subscription). Stage E
 * mounted `file` (the legacy file router over the files table; the
 * upload/download HTTP routes live in apps/web/src/routes/api/). The
 * legacy `session` router lives in @bluevoid/user (it owns no tables of
 * its own; recorded decision, stage B). Stage F mounted `user` (the
 * user-management router — also the role-promotion tool the auth stage
 * deferred first-admin promotion to; lives in @bluevoid/user beside the
 * session router) and `admin` (the legacy admin router's
 * purgeAuthTokens, which the sign-in page's DEMO branch calls). The
 * legacy `barcode` router is
 * NOT mounted here: it is an unmounted copy-paste stub of the expense
 * router (same procedures over the same `expenses` table, same
 * getById-deletes bug) — recorded in the stage B report.
 *
 * Step 4 stage A mounted `chat` (docs/step4-ws-design.md §8): the live
 * text chat HTTP API — conversations + messages, greenfield (the legacy
 * Messages affordance was an empty never-active stub). The
 * `chat.events.subscribe` SSE firehose, the fan-out registry and the
 * send rate limiter are stage B; the chat UI (routes + Header button +
 * nav entry) is stage C.
 *
 * `ping` is the step-2 wiring proof: a trivial public procedure that
 * needs no database, auth or input.
 */
export const appRouter = router({
  ping: publicProcedure.query(() => ({
    ok: true as const,
    now: new Date().toISOString(),
  })),
  address: addressRouter,
  admin: adminRouter,
  chat: chatRouter,
  customer: customerRouter,
  email: emailRouter,
  emailMessage: emailMessageRouter,
  expense: expenseRouter,
  file: fileRouter,
  globalProperty: globalPropertyRouter,
  order: orderRouter,
  product: productRouter,
  search: searchRouter,
  settings: settingsRouter,
  session: sessionRouter,
  spreadsheet: spreadsheetRouter,
  user: userRouter,
})

// Step 6.4 stage S3 (docs/step6-email-modernization-plan.md §9 row S3):
// mount the best-effort IMAP STORE/MOVE implementation behind the
// email-message flag mutations (setSeen/setStarred/bulkAction). The
// dependency runs email → email-message, so the message feature exposes
// the seam (@bluevoid/email-message/serverOps) and the email feature
// registers its ImapFlow implementation here — the aggregation point is
// where feature wiring lives. Failures are logged server-side and never
// fail the mutation (the DB is the source of truth, plan §3.2).
registerEmailMessageImapServerOps()

// Step 6.4 stage S11 (plan §5.3 step 3, §7 row S11): register the
// production XOAUTH2 access-token provider over `email_oauth_tokens`
// into the S6 seam (the decrypting, mutex'd getAccessToken — the same
// token serves SMTP XOAUTH2, the IMAP APPEND and createImapClient's
// XOAUTH2 path). Gated on the FULL wiring (EMAIL_GOOGLE_OAUTH +
// GOOGLE_CLIENT_ID/SECRET — isGoogleOAuthEnabled, the §5.1 semantics):
// with the wiring off NO provider exists, so oauth2 credentials fail
// loudly with PRECONDITION_FAILED (the S6 design rule — never a silent
// empty-password login) and zero Google network calls are possible
// (getAccessToken re-checks the flag itself before any fetch).
if (isGoogleOAuthEnabled()) {
  registerSmtpAccessTokenProvider(getGoogleAccessToken)
}

export type AppRouter = typeof appRouter
