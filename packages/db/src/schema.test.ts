import { PgTable, getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import * as schema from "./schema";

// Every table of the monorepo schema: the legacy tables ported in step
// 2, with the user feature's auth tables reconciled to Better Auth's
// Drizzle-adapter shapes in the auth stage (verificationToken became
// verification), plus the step-4 chat tables (greenfield — no legacy
// counterpart), plus the step-6.4 S1 email modernization tables
// (email_sync_states, email_oauth_tokens — plan §3.3/§3.4). The legacy
// aggregation never included the dead barcode tables (barcodes,
// barcodes_to_order), so neither does this one.
const EXPECTED_TABLES = [
  "account",
  "addresses",
  "chat_conversation_participants",
  "chat_conversations",
  "chat_messages",
  "customers",
  "email_credentials",
  "email_credentials_to_users",
  "email_messages",
  "email_messages_to_files",
  "email_oauth_tokens",
  "email_sync_states",
  "expenses",
  "files",
  "global_properties",
  "orders",
  "orders_to_email_messages",
  "orders_to_files",
  "orders_to_products",
  "orders_to_users",
  "products",
  "session",
  "spreadsheets",
  "user",
  "verification",
];

describe("schema aggregation", () => {
  it("re-exports exactly the monorepo tables (ported legacy + step-4 chat)", () => {
    const values: unknown[] = Object.values(schema);
    const names = values
      .filter((value): value is PgTable => value instanceof PgTable)
      .map((table) => getTableConfig(table).name)
      .sort();

    expect(names).toEqual([...EXPECTED_TABLES].sort());
  });
});
