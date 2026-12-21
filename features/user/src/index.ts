// @bluevoid/user — users, roles, and the Better Auth
// account/session/verification tables.
//
// Owns the user-domain tables: ported from the legacy app's Drizzle
// schema, with the NextAuth-shaped auth tables reconciled to Better
// Auth's Drizzle-adapter shapes in the auth stage (see schema.ts for
// the recorded deviations). The tRPC router and user-management UI land
// in later step 2 stages.
export * from "./schema";
