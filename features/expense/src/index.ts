// @bluevoid/expense — expenses.
//
// Owns the expenses table (ported from the legacy app's Drizzle schema)
// plus the tRPC router, service and validators the EXPENSE pages depend
// on (ported in step 2 stage B from src/server/api/expense/*).
export * from "./schema";
export * from "./validator";
export { expenseRouter } from "./router";
export { default as expenseService } from "./service";