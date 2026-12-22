// @bluevoid/user — users, roles, and the Better Auth
// account/session/verification tables.
//
// Owns the user-domain tables: ported from the legacy app's Drizzle
// schema, with the NextAuth-shaped auth tables reconciled to Better
// Auth's Drizzle-adapter shapes in the auth stage (see schema.ts for
// the recorded deviations). This stage adds the validator slice the
// ORDER domain needs (employee objects on orders); the tRPC router and
// user-management UI land in later step 2 stages.
export * from "./schema";
export * from "./validator";
// The legacy session router (src/server/api/session/router.ts) lives
// here — it owns no tables of its own and reads this feature's `user`
// table (recorded home decision, stage B); it mounts under `session`.
export { sessionRouter } from "./router";
// The legacy user-management router (src/server/api/user/router.ts)
// lands here in stage F (settings/user/auth group) — it owns no tables
// of its own either (reads the `user` table) and mounts under `user`.
// It lives in `user-router.ts` because `router.ts` already carries the
// session router (recorded decision). This is the role-promotion tool
// the Better Auth stage deferred first-admin promotion to.
export { userRouter } from "./user-router";