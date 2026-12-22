// Ported from the legacy app (src/server/api/admin/router.ts) — stage F:
// the auth pages need it (the legacy sign-in page's DEMO branch calls
// `admin.purgeAuthTokens` as the fixed-token collision workaround).
//
// Deviations (recorded):
// - `env.NEXT_PUBLIC_DEMO` (the t3-env module, apps/web-only) is read
//   straight from `process.env` with the same "true"/"1" parsing — the
//   stage-D `isClamEnabled()` precedent for feature packages.
// - the legacy `verificationTokens` table is the Better Auth `verification`
//   table (renamed in the auth stage); `db` became lazy `getDb()`.
// - the procedure ternary (publicProcedure in demo, adminProcedure
//   otherwise) is evaluated at module load exactly like legacy.
import { getDb, verification } from "@bluevoid/db";
import { adminProcedure, publicProcedure, router } from "@bluevoid/trpc";

const isDemo = (): boolean =>
  process.env.DEMO === "true" || process.env.DEMO === "1";

export const adminRouter = router({
  purgeAuthTokens: (isDemo() ? publicProcedure : adminProcedure).mutation(
    async () => {
      const db = getDb();
      await db.delete(verification);
      return { ok: true };
    },
  ),
});
