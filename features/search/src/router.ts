// Ported 1:1 from the legacy app (src/server/api/search/router.ts) during
// the step-2 verification pass.
//
// Recorded deviations: `db` became lazy `getDb()`; the `customers` /
// `orders` table objects are imported from the aggregated `@bluevoid/db`
// (the single-import pattern the db package documents) instead of the
// legacy relative `../customer/schema` / `../order/schema` paths.
// Everything else — the procedure shape, the OR-of-ilike condition
// building, the tuple return — is unchanged. The vestigial `sort` input
// (never read by the query, exactly like legacy) is kept.
//
// NOTE: until now this router had NO consumer in the new app. Its only
// legacy caller is the Header's global-search panel
// (src/components/layout/Search.tsx → `trpc.search.all`), which is part
// of the not-yet-ported Header chrome (Stage A deferred the search /
// notifications panels to a later step-2 stage that never landed). Mounting
// it here completes the legacy-mounted router set (15/15); it is gated
// (employeeProcedure) and read-only, and becomes reachable from the UI when
// the Header lands. See step2-verification-report.md.
import { z } from "zod";

import { ilike, or } from "drizzle-orm";

import { customers, getDb, orders } from "@bluevoid/db";
import { employeeProcedure, router } from "@bluevoid/trpc";

export const searchRouter = router({
  all: employeeProcedure
    .input(
      z.object({
        query: z.string().optional(),
        sort: z.enum(["desc", "asc"]).default("desc"),
        itemsPerPage: z.number().default(5),
      }),
    )
    .query(async ({ input }) => {
      const db = getDb();
      const searchCustomers = [];
      const searchOrders = [];

      if (input.query && input.query.length > 0) {
        const splitQuery = input.query.split(" ");
        for (const queryPart of splitQuery) {
          if (queryPart.length > 0) {
            for (const key of [
              "username",
              "firstname",
              "lastname",
              "companyName",
              "email",
            ]) {
              searchCustomers.push(
                ilike(
                  customers[key as keyof typeof customers.$inferSelect],
                  `%${queryPart}%`,
                ),
              );
            }
          }
        }

        for (const queryPart of splitQuery) {
          if (queryPart.length > 0) {
            searchOrders.push(ilike(orders.name, `%${queryPart}%`));
          }
        }
      }

      const resultsCustomer = db.query.customers.findMany({
        where: or(...searchCustomers),
        limit: input.itemsPerPage,
      });

      const resultsOrder = db.query.orders.findMany({
        where: or(...searchOrders),
        limit: input.itemsPerPage,
      });

      const results = await Promise.all([resultsCustomer, resultsOrder]);

      return results;
    }),
});
