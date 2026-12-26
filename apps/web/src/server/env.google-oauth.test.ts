// Step 6.4 stage S11 (plan §5.1 gate 1 — the apps/web side): the Google
// OAuth env contract — `EMAIL_GOOGLE_OAUTH` ("true"/"1" parsing, default
// off, same as DEMO) and the `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`
// passthrough that `getClientConfig().googleOAuthEnabled` combines into
// the full-wiring flag (the settings BUTTON gate).
//
// env.ts parses process.env at MODULE LOAD, so every case re-imports it
// fresh (vi.resetModules + dynamic import) with its own env stubs — the
// parse matrix is the whole point (the feature-side mirror of the
// semantics is proven in features/email/src/oauth/google.test.ts;
// features cannot import this module — dependency direction).
import { afterEach, describe, expect, it, vi } from "vitest"

async function loadEnv() {
  vi.resetModules()
  const mod = await import("@/server/env")
  return mod.env
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe("env — the Google OAuth group (§5.1)", () => {
  it("EMAIL_GOOGLE_OAUTH=true enables GOOGLE_OAUTH", async () => {
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", "true")
    const env = await loadEnv()
    expect(env.GOOGLE_OAUTH).toBe(true)
  })

  it("EMAIL_GOOGLE_OAUTH=1 enables GOOGLE_OAUTH (DEMO-parity parsing)", async () => {
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", "1")
    const env = await loadEnv()
    expect(env.GOOGLE_OAUTH).toBe(true)
  })

  it("GOOGLE_OAUTH defaults to false when the variable is unset", async () => {
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", undefined)
    const env = await loadEnv()
    expect(env.GOOGLE_OAUTH).toBe(false)
  })

  it("any other value (false, yes, empty, True) leaves GOOGLE_OAUTH off", async () => {
    for (const value of ["false", "yes", "", "True", "TRUE", "2"]) {
      vi.stubEnv("EMAIL_GOOGLE_OAUTH", value)
      const env = await loadEnv()
      expect(env.GOOGLE_OAUTH).toBe(false)
    }
  })

  // Test-purge (2026-12-26): the "GOOGLE_OAUTH is a boolean" test was
  // removed as types-already-prove — the strict toBe(true/false) matrix
  // above fails on any non-boolean value, so the typeof check added nothing.

  it("passes GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET through untouched", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", "s11-mock-client-id.apps.googleusercontent.com")
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "s11-mock-client-secret")
    const env = await loadEnv()
    expect(env.GOOGLE_CLIENT_ID).toBe("s11-mock-client-id.apps.googleusercontent.com")
    expect(env.GOOGLE_CLIENT_SECRET).toBe("s11-mock-client-secret")
  })

  it("keeps the client vars optional (unset => undefined, no parse failure)", async () => {
    vi.stubEnv("GOOGLE_CLIENT_ID", undefined)
    vi.stubEnv("GOOGLE_CLIENT_SECRET", undefined)
    const env = await loadEnv()
    expect(env.GOOGLE_CLIENT_ID).toBeUndefined()
    expect(env.GOOGLE_CLIENT_SECRET).toBeUndefined()
  })

  it("the client vars do not flip GOOGLE_OAUTH on their own (the flag is required)", async () => {
    // Half wiring (vars present, flag off) — the full-wiring combination
    // lives in getClientConfig().googleOAuthEnabled; env stays honest.
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", undefined)
    vi.stubEnv("GOOGLE_CLIENT_ID", "s11-mock-client-id")
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "s11-mock-client-secret")
    const env = await loadEnv()
    expect(env.GOOGLE_OAUTH).toBe(false)
    expect(env.GOOGLE_CLIENT_ID).toBe("s11-mock-client-id")
  })
})