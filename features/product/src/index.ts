// @bluevoid/product — products (warehouse catalogue).
//
// Owns the products table (ported from the legacy app's Drizzle schema),
// its tRPC router (legacy src/server/api/product/*) and the shared
// server-side zod primitives. The product/warehouse UI lives in apps/web
// (route ports of src/pages/erp/product + src/pages/erp/warehouse) —
// recorded decision of the step-2 domain-stage-A port.
export * from "./schema";
export * from "./validator";
export { productRouter } from "./router";
export { default as productService } from "./service";