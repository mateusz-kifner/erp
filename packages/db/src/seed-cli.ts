// CLI entry for the seed script (TODO 6.1, step 6 stage 1).
//
//   pnpm db:seed            # seed DATABASE_URL (local hosts only)
//   pnpm db:seed -- --force # also seed a non-local host, deliberately
//
// The importable API (`seedDatabase` from ./seed.ts) is what stage 6.2's
// 24h demo reseed invokes; this wrapper adds argument parsing, a .env
// fallback for the connection string and human-readable output. It never
// prints credentials — only the host/database part of the URL.

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { closeDb } from "./index";
import { seedDatabase } from "./seed";

const USAGE = `Usage: pnpm db:seed [--] [options]

Seeds the monorepo database with varied mock data (truncate + re-insert
for feature tables; users upserted; auth sessions never touched).

Options:
  --force   Skip the production guard and seed any DATABASE_URL host.
  -h, --help  Show this help.

The DATABASE_URL is read from the environment; when it is missing, the
repo-root .env and apps/web/.env are tried (in that order) so the script
works without exporting env by hand.`;

/** Minimal KEY=VALUE .env parser (no deps; quotes stripped). */
function parseEnvFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/**
 * When DATABASE_URL is unset, try the repo's .env locations (resolved
 * relative to THIS file, so the script works from any cwd). Records
 * which file supplied the value for the log line.
 */
function loadFallbackDatabaseUrl(): { url: string; source: string } | null {
  const here = dirname(fileURLToPath(import.meta.url)); // packages/db/src
  const candidates = [
    { path: resolve(here, "../../../.env"), label: "repo-root .env" },
    {
      path: resolve(here, "../../../apps/web/.env"),
      label: "apps/web/.env",
    },
  ];
  for (const candidate of candidates) {
    let text: string;
    try {
      text = readFileSync(candidate.path, "utf8");
    } catch {
      continue; // missing/unreadable — next candidate
    }
    const url = parseEnvFile(text).DATABASE_URL;
    if (url) return { url, source: candidate.label };
  }
  return null;
}

/** Host + database only — never the credentials (decision 4 spirit). */
function describeTarget(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname}`;
  } catch {
    return "<unparseable DATABASE_URL>";
  }
}

/**
 * Flatten an error's cause chain into messages — drizzle wraps driver
 * errors as "Failed query: ..." with the real cause (e.g. a varchar
 * overflow) on `error.cause`, and a seed that fails must say WHY.
 */
function describeError(error: unknown): string {
  const messages: string[] = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5; depth++) {
    if (current instanceof Error) {
      messages.push(current.message);
      current = current.cause;
    } else {
      break;
    }
  }
  return messages.join("\n  caused by: ") || String(error);
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  let force = false;
  for (const arg of args) {
    if (arg === "--force") {
      force = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log(USAGE);
      return 0;
    } else {
      console.error(`Unknown argument: ${arg}\n\n${USAGE}`);
      return 1;
    }
  }

  if (!process.env.DATABASE_URL) {
    const fallback = loadFallbackDatabaseUrl();
    if (fallback) {
      process.env.DATABASE_URL = fallback.url;
      console.log(
        `[seed] DATABASE_URL taken from ${fallback.source} (env var wins when set)`,
      );
    }
  }

  console.log(
    `[seed] target: ${
      process.env.DATABASE_URL
        ? describeTarget(process.env.DATABASE_URL)
        : "<unset>"
    }`,
  );

  try {
    const result = await seedDatabase({ force });
    console.log(
      `[seed] truncated ${result.truncatedTables.length} feature tables, ` +
        `upserted ${result.upsertedUserIds.length} users ` +
        `(${result.durationMs} ms)`,
    );
    console.log("[seed] row counts:");
    const width = Math.max(...Object.keys(result.counts).map((k) => k.length));
    for (const [table, count] of Object.entries(result.counts)) {
      console.log(`  ${table.padEnd(width)}  ${count}`);
    }
    return 0;
  } catch (error) {
    console.error(`[seed] FAILED:\n  ${describeError(error)}`);
    return 1;
  } finally {
    await closeDb().catch(() => undefined);
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`[seed] FAILED:\n  ${describeError(error)}`);
    process.exitCode = 1;
  },
);
