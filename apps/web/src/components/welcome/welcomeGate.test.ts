// welcomeGate.test.ts — the 6.6 first-run gate, pinned: the pure read/write
// semantics (null storage, empty storage, throwing storage) and the
// fail-open-to-silence rule (unavailable storage never auto-opens the
// guide). The React seam (first-run trigger, seen-on-dismissal) is pinned
// in WelcomeGuide.test.tsx over a real router.
import { describe, expect, it } from "vitest"

import {
  WELCOME_SEEN_STORAGE_KEY,
  hasSeenWelcome,
  markWelcomeSeen,
  type WelcomeStorage,
} from "./welcomeGate"

/** An in-memory `WelcomeStorage` double. */
function memoryStorage(
  seed: Record<string, string> = {},
): WelcomeStorage & { dump: () => Record<string, string> } {
  const data: Record<string, string> = { ...seed }
  return {
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value
    },
    dump: () => data,
  }
}

/** A storage whose every call throws (privacy mode / disabled storage). */
const throwingStorage: WelcomeStorage = {
  getItem: () => {
    throw new Error("storage disabled")
  },
  setItem: () => {
    throw new Error("storage disabled")
  },
}

describe("hasSeenWelcome", () => {
  it("null storage (SSR) reports SEEN — the markup never depends on storage", () => {
    expect(hasSeenWelcome(null)).toBe(true)
  })

  it("empty storage reports NOT seen (first run)", () => {
    expect(hasSeenWelcome(memoryStorage())).toBe(false)
  })

  it("a stored flag reports SEEN", () => {
    const storage = memoryStorage({ [WELCOME_SEEN_STORAGE_KEY]: "1" })
    expect(hasSeenWelcome(storage)).toBe(true)
  })

  it("a throwing storage reports SEEN (fail-open-to-silence — never a nag)", () => {
    expect(hasSeenWelcome(throwingStorage)).toBe(true)
  })
})

describe("markWelcomeSeen", () => {
  it("writes the namespaced flag", () => {
    const storage = memoryStorage()
    markWelcomeSeen(storage)
    expect(storage.dump()[WELCOME_SEEN_STORAGE_KEY]).toBe("1")
    expect(hasSeenWelcome(storage)).toBe(true)
  })

  it("is idempotent", () => {
    const storage = memoryStorage()
    markWelcomeSeen(storage)
    markWelcomeSeen(storage)
    expect(storage.dump()[WELCOME_SEEN_STORAGE_KEY]).toBe("1")
  })

  it("null storage is a no-op (no crash)", () => {
    expect(() => markWelcomeSeen(null)).not.toThrow()
  })

  it("a throwing storage is swallowed", () => {
    expect(() => markWelcomeSeen(throwingStorage)).not.toThrow()
  })
})