// Demo-mode automatic reseed (TODO 6.2, step 6 stage 2).
//
// When DEMO is on, the database must land PRISTINE: the operator opens the
// app and finds freshly seeded data, even if the dev database was mutated
// during yesterday's manual testing. This module owns the "every 24h" half
// of 6.2; the passwordless-auth half lives in apps/web/src/server/auth.ts
// (the magicLink plugin wired without SMTP under DEMO).
//
// ── Design decisions (recorded per the stage kickoff) ─────────────────────
//
// 1. CHECK TIMING: `startDemoMaintenance()` runs the age check immediately
//    (fire-and-forget) and then re-checks HOURLY, so a server that stays up
//    past 24h still reseeds. TanStack Start has no server-startup hook, so
//    apps/web calls this from `getSessionFromHeaders` (src/server/session.ts)
//    — the first request that touches the session path is the earliest moment
//    app code runs in ANY runtime (dev SSR, tRPC, prod). The first page paint
//    may therefore race the initial reseed by a second or two; the data
//    settles on its own (recorded limitation, measured in the stage report).
//
// 2. MARKER STORAGE: a JSON file in the user's home directory
//    (`~/.bluevoid-demo-reseed.json`), NOT a database table:
//    - durable: survives DB reseeds (the file is outside the seed's truncate
//      set), container restarts and repo re-checkouts (home dir is
//      cwd/bundle independent — `import.meta.url`-relative paths break in
//      built bundles, `process.cwd()` depends on the launcher);
//    - reseed-safe: losing the file only costs one extra (idempotent) reseed;
//    - multi-DB correct: the marker carries a `key` (host:port/database of
//      the DATABASE_URL, credentials stripped) — a marker written for another
//      database never suppresses a reseed of this one;
//    - a home-dir file keeps demo state OUT of the production schema (no
//      migration for demo-only operational state).
//    Unreadable/corrupt marker → treated as "never reseeded" (fail-safe: the
//    reseed is idempotent, reseeding too often is harmless, too rarely is not).
//
// 3. PRODUCTION SAFETY: the reseed calls `seedDatabase()` WITHOUT `force`,
//    so the stage-1 guard applies: a non-local DATABASE_URL host (production)
//    makes the seed THROW — logged loudly, marker NOT written, retried on the
//    next hourly tick. Demo reseed can never point at a production database
//    unless an operator explicitly overrides the guard elsewhere. The
//    passwordless-auth half is gated by the same DEMO flag and is inert
//    without it (DEMO off → this module returns before touching anything).
//
// 4. DEMO PARSING: `process.env.DEMO === "true" || === "1"` — the same
//    legacy NEXT_PUBLIC_DEMO parsing apps/web/src/server/env.ts and
//    features/admin/src/router.ts use (stage-D precedent for packages
//    reading the flag directly).
//
// 5. NO CONCURRENT SEEDS: a module-level in-flight guard serializes
//    maybeReseedForDemo (two parallel first requests must not double-seed);
//    a `Symbol.for` globalThis flag makes startDemoMaintenance exactly-once
//    per process (survives vite HMR re-imports, same process).
//
// 6. The hourly interval is unref'd: it must never keep a short-lived process
//    alive — the app server's own handles do that while it runs.

import { readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { seedDatabase, ensureDemoAdminUser } from "./seed";

/** The 24h gate: a reseed is due when the marker is at least this old. */
export const DEMO_RESEED_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** How often the maintenance loop re-checks the marker (not the reseed
 *  interval — the 24h gate lives in `shouldReseedDemo`). */
export const DEMO_RESEED_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** Marker file name in the home directory (decision 2). */
export const DEMO_RESEED_MARKER_FILENAME = ".bluevoid-demo-reseed.json";

/** Legacy NEXT_PUBLIC_DEMO parsing (decision 4). */
export function isDemoEnv(env: Record<string, string | undefined> = process.env): boolean {
  return env.DEMO === "true" || env.DEMO === "1";
}

export interface DemoReseedMarker {
  /** host:port/database of the DATABASE_URL this marker belongs to —
   *  credentials stripped (decision 2). */
  key: string;
  /** Epoch millis of the last SUCCESSFUL reseed. */
  lastReseedAt: number;
}

/**
 * The marker key: `${hostname}${port?}${pathname}` of the connection string,
 * credentials never included. Sentinels for the degenerate cases: "<unset>"
 * (no DATABASE_URL — the seed will throw its own canonical error) and
 * "<unparseable>" (the seed guard fails closed on those too).
 */
export function demoReseedMarkerKey(databaseUrl: string | undefined): string {
  if (!databaseUrl) return "<unset>";
  try {
    const url = new URL(databaseUrl);
    const port = url.port ? `:${url.port}` : "";
    return `${url.hostname}${port}${url.pathname}`;
  } catch {
    return "<unparseable>";
  }
}

/**
 * The pure age check (unit-tested): reseed when there is no marker, the
 * marker belongs to another database, its timestamp is unusable, or it is at
 * least `intervalMs` old. A marker with a FUTURE timestamp (clock moved
 * backwards) yields a negative age → no reseed until the clock catches up —
 * recorded; churning reseeds every hour would be worse than one late one.
 */
export function shouldReseedDemo(
  marker: DemoReseedMarker | null,
  key: string,
  now: number,
  intervalMs: number = DEMO_RESEED_INTERVAL_MS,
): boolean {
  if (!marker) return true;
  if (marker.key !== key) return true;
  if (!Number.isFinite(marker.lastReseedAt)) return true;
  return now - marker.lastReseedAt >= intervalMs;
}

/** Tolerant parse: anything malformed → null (→ treated as "never reseeded"). */
export function parseDemoReseedMarker(text: string): DemoReseedMarker | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { key, lastReseedAt } = parsed as Record<string, unknown>;
    if (typeof key !== "string" || typeof lastReseedAt !== "number") return null;
    return { key, lastReseedAt };
  } catch {
    return null;
  }
}

export function serializeDemoReseedMarker(marker: DemoReseedMarker): string {
  return `${JSON.stringify(marker, null, 2)}\n`;
}

/** The marker file path (decision 2). */
export function demoReseedMarkerPath(): string {
  return join(homedir(), DEMO_RESEED_MARKER_FILENAME);
}

export type DemoReseedOutcome =
  | "skipped-demo-off"
  | "skipped-fresh"
  | "seeded"
  | "failed";

export interface MaybeReseedOptions {
  /** Override the marker file (tests). */
  markerPath?: string;
  /** Override "now" (tests). */
  now?: number;
  /** Override the 24h gate (tests). */
  intervalMs?: number;
  /** Override the logger (tests; default prefixes `[demo-reseed]`). */
  log?: (message: string) => void;
}

/** In-flight guard (decision 5): parallel first requests share ONE seed. */
let inFlight: Promise<DemoReseedOutcome> | undefined;

/**
 * Run one age-check-then-reseed cycle. Never rejects: every failure is
 * logged and returned as "failed" (the marker is only written after a
 * SUCCESSFUL seed, so a failed reseed retries on the next tick).
 */
export async function maybeReseedForDemo(
  options: MaybeReseedOptions = {},
): Promise<DemoReseedOutcome> {
  if (!isDemoEnv()) return "skipped-demo-off";
  if (inFlight) return inFlight;
  const run = doMaybeReseed(options);
  inFlight = run.finally(() => {
    inFlight = undefined;
  });
  return run;
}

async function doMaybeReseed(
  options: MaybeReseedOptions,
): Promise<DemoReseedOutcome> {
  const log =
    options.log ?? ((message: string) => console.log(`[demo-reseed] ${message}`));
  const now = options.now ?? Date.now();
  const markerPath = options.markerPath ?? demoReseedMarkerPath();
  const key = demoReseedMarkerKey(process.env.DATABASE_URL);

  let marker: DemoReseedMarker | null = null;
  try {
    marker = parseDemoReseedMarker(await readFile(markerPath, "utf8"));
  } catch {
    marker = null; // missing / unreadable / corrupt → reseed (decision 2)
  }

  if (!shouldReseedDemo(marker, key, now, options.intervalMs)) {
    return "skipped-fresh";
  }

  const age =
    marker !== null && marker.key === key
      ? (now - marker.lastReseedAt) / 3_600_000
      : null;
  log(
    `reseed due (last: ${
      age === null ? "never / marker for another database" : `${age.toFixed(1)}h ago`
    }; interval ${((options.intervalMs ?? DEMO_RESEED_INTERVAL_MS) / 3_600_000).toFixed(0)}h; target ${key}) — seeding...`,
  );

  try {
    // NO force option — the production guard applies (decision 3).
    const result = await seedDatabase();
    log(
      `seeded ${result.truncatedTables.length} feature tables + ` +
        `${result.upsertedUserIds.length} users in ${result.durationMs} ms`,
    );
    try {
      await writeFile(
        markerPath,
        serializeDemoReseedMarker({ key, lastReseedAt: Date.now() }),
        "utf8",
      );
    } catch (error) {
      log(
        `WARNING: seed succeeded but the marker could not be written (${describeErrorChain(error)}) — the next check will reseed again`,
      );
    }
    return "seeded";
  } catch (error) {
    log(`FAILED — the database was NOT reseeded:\n  ${describeErrorChain(error)}`);
    return "failed";
  }
}

const STARTED_KEY = Symbol.for("bluevoid.demo-reseed.started");

/**
 * Start the demo maintenance loop (exactly once per process — decision 5).
 * NO-OP when DEMO is off: no banner, no check, no interval, no file access —
 * the "DEMO off changes nothing" half of the stage bar.
 */
export function startDemoMaintenance(): void {
  if (!isDemoEnv()) return;
  const globals = globalThis as Record<symbol, unknown>;
  if (globals[STARTED_KEY]) return;
  globals[STARTED_KEY] = true;

  console.log(
    "[demo-reseed] ═════════════════════════════════════════════════───\n" +
      "[demo-reseed]  DEMO mode is ON.\n" +
      "[demo-reseed]  - automatic reseed every 24h (checked on the first\n" +
      "[demo-reseed]    server request, then hourly)\n" +
      "[demo-reseed]  - passwordless demo sign-in is enabled (no Discord/SMTP)\n" +
      "[demo-reseed]  - the seed guard only reseeds LOCAL DATABASE_URL hosts —\n" +
      "[demo-reseed]    a production database is refused loudly, never seeded.\n" +
      "[demo-reseed] ═════════════════════════════════════════════════───",
  );

  // TODO error fixing 3: provision the DEMO_ADMIN demo account at boot.
  // Idempotent (ensureDemoAdminUser upserts by email) and a no-op unless
  // DEMO is on and DEMO_ADMIN names an address. Fire-and-forget like the
  // reseed tick below — a failure here must not block demo maintenance, and
  // the sign-in page re-ensures it on demand anyway.
  void ensureDemoAdminUser().catch((error: unknown) => {
    console.error("[demo-reseed] DEMO_ADMIN account ensure failed:", error);
  });

  const tick = () => {
    void maybeReseedForDemo().catch((error: unknown) => {
      console.error("[demo-reseed] unexpected maintenance error:", error);
    });
  };
  tick();
  const interval = setInterval(tick, DEMO_RESEED_CHECK_INTERVAL_MS);
  // Never keep a short-lived process alive (decision 6).
  interval.unref?.();
}

/**
 * Flatten an error's cause chain into messages — same rationale as the seed
 * CLI's private helper (a failed reseed must say WHY). Duplicated rather
 * than shared because seed-cli.ts self-executes on import (main() runs at
 * module load), so nothing can be imported from it.
 */
function describeErrorChain(error: unknown): string {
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
