// Single schema aggregation point for the whole monorepo.
//
// Every feature package (features/<feature>) owns its tables and exports
// them through its "./schema" subpath; this file re-exports the union so
// `drizzle-kit generate` always diffs against ALL feature schemas and
// writes into the ONE migration journal in ./migrations, and so the app
// gets every table and relation from a single @bluevoid/db import.
//
// The "./schema" subpath — not the feature root — is what gets aggregated
// here: when feature routers and UI land, the root export surface grows
// with them, and those dependencies must not be dragged into drizzle-kit's
// schema bundle.
//
// Schema-less domains (admin, barcode, search, session, settings) have
// nothing to aggregate. The legacy barcode tables are deliberately absent:
// they were dead code (never in the legacy schemas.ts aggregation, never
// migrated, unused by the legacy barcode router).
export * from "@bluevoid/address/schema";
export * from "@bluevoid/chat/schema";
export * from "@bluevoid/customer/schema";
export * from "@bluevoid/email/schema";
export * from "@bluevoid/email-message/schema";
export * from "@bluevoid/expense/schema";
export * from "@bluevoid/file/schema";
export * from "@bluevoid/global-property/schema";
export * from "@bluevoid/order/schema";
export * from "@bluevoid/product/schema";
export * from "@bluevoid/spreadsheet/schema";
export * from "@bluevoid/user/schema";
