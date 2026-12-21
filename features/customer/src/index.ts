// @bluevoid/customer — customers.
//
// Owns the customers table (ported from the legacy app's Drizzle schema)
// plus the tRPC router and service the ORDER page's customer view
// depends on. The customer list UI lands in a later step 2 stage.
export * from "./schema";
export * from "./validator";
export { customerRouter } from "./router";
export { default as customerService } from "./service";