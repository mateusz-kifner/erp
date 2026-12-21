import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

/**
 * Thin Drizzle client for the whole monorepo.
 *
 * Ports the legacy connection pattern from the old Next.js app
 * (root `src/server/db/index.ts` + root `drizzle.config.ts`):
 * postgres-js driver, a single `DATABASE_URL`, schema attached to the
 * client. Differences from the legacy module:
 *
 * - The client is created lazily via `getDb()` instead of at import
 *   time, so importing this package (typecheck, drizzle-kit, client
 *   builds) never requires a database or env var.
 * - No t3-env validation layer here for now; the env contract lands
 *   with the app-level env/auth stage. `DATABASE_URL` is the only
 *   required variable, same as legacy.
 */

export type DB = PostgresJsDatabase<typeof schema>;

let cachedClient: ReturnType<typeof postgres> | undefined;
let cachedDb: DB | undefined;

export function getDb(connectionString?: string): DB {
  const url = connectionString ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set — copy .env.example or export DATABASE_URL before using the database",
    );
  }
  if (!cachedDb) {
    cachedClient = postgres(url);
    cachedDb = drizzle(cachedClient, { schema });
  }
  return cachedDb;
}

/** Close the underlying connection pool (e.g. at process shutdown or in tests). */
export async function closeDb(): Promise<void> {
  if (cachedClient) {
    await cachedClient.end();
    cachedClient = undefined;
    cachedDb = undefined;
  }
}

export { schema };
export * from "./schema";
// Shared audit columns for feature schemas; also available as the
// "@bluevoid/db/metadata" subpath (the leaf module feature schemas import
// directly, keeping them clear of this entry point's module cycle).
export * from "./metadata";
