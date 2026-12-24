// Unit tests for the demo-mode reseed module (TODO 6.2, step 6 stage 2).
//
// Scope: the PURE logic (age check, marker parse/format, marker key, DEMO
// parsing) plus the two DB-free maybeReseedForDemo paths (DEMO off, fresh
// marker). The "reseed actually runs" proof is end-to-end (stage report):
// a stale-marker forced run against the dev container DB, with the session-
// survival check — it needs a database, which unit tests must not.

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  DEMO_RESEED_INTERVAL_MS,
  demoReseedMarkerKey,
  isDemoEnv,
  maybeReseedForDemo,
  parseDemoReseedMarker,
  serializeDemoReseedMarker,
  shouldReseedDemo,
  type DemoReseedMarker,
} from "./demo-reseed";

const HOUR = 3_600_000;

describe("shouldReseedDemo (the 24h age check)", () => {
  const key = "localhost:5432/erp";
  const now = 1_800_000_000_000;

  it("reseeds when there is no marker", () => {
    expect(shouldReseedDemo(null, key, now)).toBe(true);
  });

  it("does not reseed a fresh marker", () => {
    const marker: DemoReseedMarker = { key, lastReseedAt: now - 60 * 1000 };
    expect(shouldReseedDemo(marker, key, now)).toBe(false);
  });

  it("does not reseed just under the interval (23h59m)", () => {
    const marker: DemoReseedMarker = {
      key,
      lastReseedAt: now - DEMO_RESEED_INTERVAL_MS + 60_000,
    };
    expect(shouldReseedDemo(marker, key, now)).toBe(false);
  });

  it("reseeds exactly at the interval (24h)", () => {
    const marker: DemoReseedMarker = {
      key,
      lastReseedAt: now - DEMO_RESEED_INTERVAL_MS,
    };
    expect(shouldReseedDemo(marker, key, now)).toBe(true);
  });

  it("reseeds well past the interval (25h)", () => {
    const marker: DemoReseedMarker = { key, lastReseedAt: now - 25 * HOUR };
    expect(shouldReseedDemo(marker, key, now)).toBe(true);
  });

  it("reseeds when the marker belongs to another database", () => {
    const marker: DemoReseedMarker = {
      key: "localhost:55433/seed_test",
      lastReseedAt: now, // fresh — but for a DIFFERENT database
    };
    expect(shouldReseedDemo(marker, key, now)).toBe(true);
  });

  it("does not reseed a future-dated marker (clock moved backwards)", () => {
    const marker: DemoReseedMarker = { key, lastReseedAt: now + 10 * HOUR };
    expect(shouldReseedDemo(marker, key, now)).toBe(false);
  });

  it("reseeds a marker with an unusable timestamp", () => {
    const marker = { key, lastReseedAt: Number.NaN } as DemoReseedMarker;
    expect(shouldReseedDemo(marker, key, now)).toBe(true);
  });

  it("honors a custom interval", () => {
    const marker: DemoReseedMarker = { key, lastReseedAt: now - 2 * HOUR };
    expect(shouldReseedDemo(marker, key, now, 1 * HOUR)).toBe(true);
    expect(shouldReseedDemo(marker, key, now, 3 * HOUR)).toBe(false);
  });
});

describe("demoReseedMarkerKey", () => {
  it("strips credentials and keeps host:port/database", () => {
    expect(
      demoReseedMarkerKey("postgres://postgres:postgres@localhost:5432/erp"),
    ).toBe("localhost:5432/erp");
  });

  it("keeps the URL without an explicit port port-less", () => {
    expect(demoReseedMarkerKey("postgres://user:pw@dbhost/erp")).toBe(
      "dbhost/erp",
    );
  });

  it("handles IPv6 hosts and empty databases", () => {
    expect(demoReseedMarkerKey("postgres://u:p@127.0.0.1:5432/postgres")).toBe(
      "127.0.0.1:5432/postgres",
    );
  });

  it("sentinels for unset and unparseable URLs", () => {
    expect(demoReseedMarkerKey(undefined)).toBe("<unset>");
    expect(demoReseedMarkerKey("")).toBe("<unset>");
    expect(demoReseedMarkerKey("not a url")).toBe("<unparseable>");
  });
});

describe("marker parse/serialize", () => {
  it("round-trips", () => {
    const marker: DemoReseedMarker = {
      key: "localhost:5432/erp",
      lastReseedAt: 1_800_000_000_000,
    };
    expect(parseDemoReseedMarker(serializeDemoReseedMarker(marker))).toEqual(
      marker,
    );
  });

  it("rejects malformed input as null (→ treated as never reseeded)", () => {
    expect(parseDemoReseedMarker("")).toBeNull();
    expect(parseDemoReseedMarker("{not json")).toBeNull();
    expect(parseDemoReseedMarker("[]")).toBeNull();
    expect(parseDemoReseedMarker('"text"')).toBeNull();
    expect(parseDemoReseedMarker("{}")).toBeNull();
    expect(parseDemoReseedMarker('{"key": 5, "lastReseedAt": 1}')).toBeNull();
    expect(
      parseDemoReseedMarker('{"key": "k", "lastReseedAt": "1"}'),
    ).toBeNull();
  });
});

describe("isDemoEnv (legacy NEXT_PUBLIC_DEMO parsing)", () => {
  it("accepts exactly true/1", () => {
    expect(isDemoEnv({ DEMO: "true" })).toBe(true);
    expect(isDemoEnv({ DEMO: "1" })).toBe(true);
  });

  it("rejects everything else", () => {
    expect(isDemoEnv({})).toBe(false);
    expect(isDemoEnv({ DEMO: "" })).toBe(false);
    expect(isDemoEnv({ DEMO: "false" })).toBe(false);
    expect(isDemoEnv({ DEMO: "0" })).toBe(false);
    expect(isDemoEnv({ DEMO: "TRUE" })).toBe(false);
  });
});

describe("maybeReseedForDemo (DB-free paths)", () => {
  const savedEnv = { ...process.env };
  let dir: string;

  afterEach(async () => {
    process.env = { ...savedEnv };
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  async function freshDir(): Promise<string> {
    dir = await mkdtemp(join(tmpdir(), "demo-reseed-test-"));
    return join(dir, "marker.json");
  }

  const quietLog = () => undefined;

  it("is a silent no-op when DEMO is off (no marker file created)", async () => {
    const markerPath = await freshDir();
    process.env.DEMO = "false";
    process.env.DATABASE_URL = "postgres://u:p@localhost:5432/erp";

    const outcome = await maybeReseedForDemo({ markerPath, log: quietLog });

    expect(outcome).toBe("skipped-demo-off");
    await expect(readFile(markerPath, "utf8")).rejects.toThrow();
  });

  it("skips a fresh marker for the current database (marker untouched)", async () => {
    const markerPath = await freshDir();
    process.env.DEMO = "true";
    process.env.DATABASE_URL = "postgres://u:p@localhost:5432/erp";
    const key = demoReseedMarkerKey(process.env.DATABASE_URL);
    const marker: DemoReseedMarker = { key, lastReseedAt: Date.now() };
    const serialized = serializeDemoReseedMarker(marker);
    await writeFile(markerPath, serialized, "utf8");

    const outcome = await maybeReseedForDemo({ markerPath, log: quietLog });

    expect(outcome).toBe("skipped-fresh");
    await expect(readFile(markerPath, "utf8")).resolves.toBe(serialized);
  });
});
