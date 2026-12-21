import { publicProcedure, router } from "@/server/trpc"
import { addressRouter } from "@bluevoid/address"
import { customerRouter } from "@bluevoid/customer"
import { emailRouter } from "@bluevoid/email"
import { emailMessageRouter } from "@bluevoid/email-message"
import { expenseRouter } from "@bluevoid/expense"
import { fileRouter } from "@bluevoid/file"
import { globalPropertyRouter } from "@bluevoid/global-property"
import { orderRouter } from "@bluevoid/order"
import { productRouter } from "@bluevoid/product"
import { settingsRouter } from "@bluevoid/settings"
import { sessionRouter } from "@bluevoid/user"
import { spreadsheetRouter } from "@bluevoid/spreadsheet"

/**
 * Root router aggregation point.
 *
 * Feature packages (features/<feature>) own their routers and expose
 * them from their package index; this file is the single place where
 * they get mounted, mirroring the legacy `src/server/api/root.ts`.
 *
 * Mount names match the legacy root router exactly (camelCase:
 * `globalProperty`, ...). The legacy routers not yet ported (admin,
 * search, user) mount in later step 2 stages. Stage D mounted
 * `email` (the IMAP router), `emailMessage` (fetched messages) and
 * `settings` — the settings mount carries ONLY the mail-credential
 * management procedures the legacy settings router held over email's
 * tables; the settings pages and the rest of the settings domain land
 * with the settings stage (recorded in features/settings/src/router.ts,
 * incl. the skipped `randomNumber` WebSocket subscription). Stage E
 * mounted `file` (the legacy file router over the files table; the
 * upload/download HTTP routes live in apps/web/src/routes/api/). The
 * legacy `session` router lives in @bluevoid/user (it owns no tables of
 * its own; recorded decision, stage B). The legacy `barcode` router is
 * NOT mounted here: it is an unmounted copy-paste stub of the expense
 * router (same procedures over the same `expenses` table, same
 * getById-deletes bug) — recorded in the stage B report.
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
  customer: customerRouter,
  email: emailRouter,
  emailMessage: emailMessageRouter,
  expense: expenseRouter,
  file: fileRouter,
  globalProperty: globalPropertyRouter,
  order: orderRouter,
  product: productRouter,
  settings: settingsRouter,
  session: sessionRouter,
  spreadsheet: spreadsheetRouter,
})

export type AppRouter = typeof appRouter
