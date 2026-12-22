// @bluevoid/search — global search across customers + orders.
//
// Owns the `search` tRPC router (ported from the legacy app's
// src/server/api/search/router.ts during the step-2 verification pass).
// Schema-less domain: it queries the customers/orders tables owned by
// @bluevoid/customer and @bluevoid/order through the aggregated
// @bluevoid/db client, so it aggregates nothing into the migration
// journal.
//
// The router's only consumer is the Header's global-search panel, which
// is not yet ported (Stage-A-deferred Header chrome); the procedure is
// mounted and gated (employeeProcedure) and becomes reachable when the
// Header lands. See step2-verification-report.md.
export { searchRouter } from "./router";
