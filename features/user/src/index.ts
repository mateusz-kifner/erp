// @bluevoid/user — users and roles, plus the legacy NextAuth
// account/session/verificationToken tables.
//
// Owns the user-domain tables (ported from the legacy app's Drizzle
// schema); the Better Auth stage decides the auth tables' fate. tRPC
// router and UI land in later step 2 stages.
export * from "./schema";
