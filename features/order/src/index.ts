// @bluevoid/order — orders and their files/products/users/email-messages
// join tables.
//
// Owns the orders + orders_to_* tables (ported from the legacy app's
// Drizzle schema); tRPC router and UI land in later step 2 stages.
export * from "./schema";
