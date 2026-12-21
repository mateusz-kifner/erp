// @bluevoid/global-property — global properties (shared setting data).
//
// Owns the global_properties table (ported from the legacy app's Drizzle
// schema) plus the tRPC router and service (the product page reads the
// "size" category through it). The global-properties UI lands in a
// later step 2 stage.
export * from "./schema";
export * from "./validator";
export { globalPropertyRouter } from "./router";
export { default as globalPropertyService } from "./service";