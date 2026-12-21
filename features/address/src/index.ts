// @bluevoid/address — addresses for customers and orders.
//
// Owns the addresses table (ported from the legacy app's Drizzle schema)
// plus the tRPC router, service, validator and the addressToString
// display helper the order/customer UI renders through. The full address
// UI lands in a later step 2 stage.
export * from "./schema";
export * from "./validator";
export * from "./utils";
export { addressRouter } from "./router";
export { default as addressService } from "./service";