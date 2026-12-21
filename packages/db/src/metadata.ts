import { timestamp, varchar } from "drizzle-orm/pg-core";

/**
 * Audit-trail columns shared by every metadata-bearing table, ported from
 * the legacy app's src/server/db/_metadata.ts. Feature schemas spread this
 * into their tables; it lives here (and nowhere else) so all features get
 * identical created/updated bookkeeping.
 *
 * Imported as `@bluevoid/db/metadata` — a leaf module, so the cyclic
 * feature-schema graph never reads it mid-initialization.
 */
export const metadata = {
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  createdById: varchar("created_by_id", { length: 255 }),
  updatedById: varchar("updated_by_id", { length: 255 }),
};
