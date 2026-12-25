// Unit tests for the demo-login helpers (TODO error fixing 3: one demo
// login per role, admin gated behind DEMO_ADMIN).
//
// Scope: the PURE logic (buildDemoLoginOptions, the DEMO_LOGIN_USERS ↔
// SEED_USERS consistency contract) plus the DB-free gating paths of
// ensureDemoAdminUser (DEMO off, no email named). The provisioning write
// itself is NOT unit-tested — it needs a database, which unit tests must
// not require; its proof is the end-to-end sign-in verification recorded
// in the stage report (same split as demo-reseed.test.ts).

import { afterEach, describe, expect, it } from "vitest";

import {
  buildDemoLoginOptions,
  DEMO_LOGIN_USERS,
  ensureDemoAdminUser,
  SEED_USERS,
} from "./seed";

describe("buildDemoLoginOptions", () => {
  it("offers only the static non-admin logins when no admin email is named", () => {
    expect(buildDemoLoginOptions(null)).toEqual(DEMO_LOGIN_USERS);
    expect(buildDemoLoginOptions(undefined)).toEqual(DEMO_LOGIN_USERS);
    expect(buildDemoLoginOptions("")).toEqual(DEMO_LOGIN_USERS);
    expect(buildDemoLoginOptions("   ")).toEqual(DEMO_LOGIN_USERS);
    for (const logins of [null, undefined, "", "   "].map(
      buildDemoLoginOptions,
    )) {
      expect(logins.some((login) => login.role === "admin")).toBe(false);
    }
  });

  it("appends an admin login with the trimmed email when one is named", () => {
    const logins = buildDemoLoginOptions("  demo-admin@example.com  ");

    expect(logins).toHaveLength(DEMO_LOGIN_USERS.length + 1);
    expect(logins.at(-1)).toEqual({
      role: "admin",
      name: "Admin",
      email: "demo-admin@example.com",
    });
    // The static entries keep their order ahead of the admin one.
    expect(logins.slice(0, -1)).toEqual(DEMO_LOGIN_USERS);
  });
});

describe("DEMO_LOGIN_USERS ↔ SEED_USERS consistency", () => {
  // The static demo logins point at SEEDED accounts (the seed creates the
  // users); if someone renames or re-roles a seed user, the demo button
  // would sign into the wrong role — this test guards that drift.
  it("every static demo login exists in SEED_USERS with the same role", () => {
    for (const login of DEMO_LOGIN_USERS) {
      const seeded = SEED_USERS.find((user) => user.email === login.email);
      expect(seeded, `no seeded user for demo login ${login.email}`).toBeDefined();
      expect(seeded?.role).toBe(login.role);
    }
  });
});

describe("ensureDemoAdminUser (DB-free gating paths)", () => {
  const savedEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it("is a no-op when DEMO is off, even with an email named", async () => {
    process.env.DEMO = "false";
    // "" ≡ unset for the gate (it trims before checking); afterEach
    // restores the real env regardless.
    process.env.DEMO_ADMIN = "";

    // Must not reach the database (no DATABASE_URL needed) — the gate
    // returns before getDb().
    await expect(ensureDemoAdminUser("demo-admin@example.com")).resolves.toBeNull();
  });

  it("is a no-op when DEMO is on but no email is named", async () => {
    process.env.DEMO = "true";
    process.env.DEMO_ADMIN = "";

    await expect(ensureDemoAdminUser()).resolves.toBeNull();
    await expect(ensureDemoAdminUser("   ")).resolves.toBeNull();
  });
});
