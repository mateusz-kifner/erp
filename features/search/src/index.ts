// @bluevoid/search — global search across customers + orders.
//
// Owns the `search` tRPC router (ported from the legacy app's
// src/server/api/search/router.ts during the step-2 verification pass).
// Schema-less domain: it queries the customers/orders tables owned by
// @bluevoid/customer and @bluevoid/order through the aggregated
// @bluevoid/db client, so it aggregates nothing into the migration
// journal.
//
// The router's UI consumer is the Header's global-search panel
// (apps/web/src/components/layout/Search.tsx → `trpc.search.all`), which
// landed with the step-2 Header-chrome stage after this router was mounted
// (stage-A-deferred Header chrome); the procedure is gated
// (employeeProcedure) and read-only. See step2-verification-report.md.
export { searchRouter } from "./router";
