import { publicProcedure, router } from "@/server/trpc"
import { addressRouter } from "@bluevoid/address"
import { customerRouter } from "@bluevoid/customer"
import { expenseRouter } from "@bluevoid/expense"
import { globalPropertyRouter } from "@bluevoid/global-property"
import { orderRouter } from "@bluevoid/order"
import { productRouter } from "@bluevoid/product"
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
 * email, emailMessage, file, search, settings, user) mount in later
 * step 2 stages — the file/email-message packages currently carry only
 * the validator/config slices the ORDER domain needs. The legacy
 * `session` router lives in @bluevoid/user (it owns no tables of its
 * own; recorded decision, stage B). The legacy `barcode` router is NOT
 * mounted here: it is an unmounted copy-paste stub of the expense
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
  expense: expenseRouter,
  globalProperty: globalPropertyRouter,
  order: orderRouter,
  product: productRouter,
  session: sessionRouter,
  spreadsheet: spreadsheetRouter,
})

export type AppRouter = typeof appRouter
