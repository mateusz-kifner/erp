// Single schema aggregation point for the whole monorepo.
//
// Every feature package (features/<feature>) owns its tables and exports
// its Drizzle schema from its package index; this file re-exports the
// union so `drizzle-kit generate` always diffs against ALL feature
// schemas and writes into the ONE migration journal in ./migrations.
//
// Intentionally empty for now — the schema port lands in a later step 2
// stage. Legacy reference: src/server/db/schemas.ts (root of the repo).
export type {};
