import type { Config } from "drizzle-kit";

/**
 * Drizzle Kit config for the ONE migration journal of the monorepo.
 *
 * Ported from the legacy root `drizzle.config.ts`. Differences:
 *
 * - Schema aggregation happens through `src/schema.ts`, which will
 *   re-export every feature package's tables (features own their own
 *   tables; this journal is the single place migrations accumulate).
 * - `DATABASE_URL` is no longer required at config load: `generate`
 *   never touches the database, and `migrate`/`push` fail loudly on
 *   their own when the URL is missing. (Legacy threw here, which also
 *   blocked `generate` without env.)
 * - Env comes from the shell; unlike legacy there is no dotenv import,
 *   because pnpm runs this config with cwd=packages/db where the repo
 *   root `.env` is not picked up.
 */
export default {
  schema: "./src/schema.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
} satisfies Config;
