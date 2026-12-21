// @bluevoid/order — orders and their files/products/users/email-messages
// join tables.
//
// Owns the orders + orders_to_* tables (ported from the legacy app's
// Drizzle schema), the tRPC router, the service (with its seven relation
// modules ported from the legacy src/server/api/order/service/) and the
// validators. The order page UI (apps/web routes) is ported on top of
// these in the client stage of step 2.
export * from "./schema";
export * from "./validator";
export { orderRouter } from "./router";
export { default as orderService } from "./service";