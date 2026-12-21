import { publicProcedure, router } from "@/server/trpc"
import { addressRouter } from "@bluevoid/address"
import { customerRouter } from "@bluevoid/customer"
import { globalPropertyRouter } from "@bluevoid/global-property"
import { orderRouter } from "@bluevoid/order"
import { productRouter } from "@bluevoid/product"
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
 * email, emailMessage, expense, file, search, session, settings, user)
 * mount in later step 2 stages — the file/email-message/user packages
 * currently carry only the validator/config slices the ORDER domain
 * needs.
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
  globalProperty: globalPropertyRouter,
  order: orderRouter,
  product: productRouter,
  spreadsheet: spreadsheetRouter,
})

export type AppRouter = typeof appRouter
