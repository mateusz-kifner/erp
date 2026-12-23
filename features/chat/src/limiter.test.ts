// Offline unit tests for the per-user send rate limiter (step 4 stage
// B, design §5.5: 30/min sustained, burst 10 → TOO_MANY_REQUESTS at
// the router seam). Token-bucket semantics with an injectable clock —
// no timers, no DB.
import { describe, expect, it } from "vitest";

import {
  createRateLimiter,
  SEND_BURST_CAPACITY,
  SEND_SUSTAINED_PER_MINUTE,
  sendRateLimiter,
} from "./limiter";

/** The production shape: burst 10, sustained 30/min. */
const production = () =>
  createRateLimiter({
    capacity: SEND_BURST_CAPACITY,
    refillPerMs: SEND_SUSTAINED_PER_MINUTE / 60_000,
  });

describe("createRateLimiter (design §5.5)", () => {
  it("allows the literal burst back-to-back, then denies", () => {
    const limiter = production();
    const now = 1_000_000;
    for (let i = 0; i < SEND_BURST_CAPACITY; i++) {
      expect(limiter.allow("alice", now)).toBe(true);
    }
    // The 11th send inside the burst window is denied.
    expect(limiter.allow("alice", now)).toBe(false);
  });

  it("denies again immediately after a denial (no token consumed on deny)", () => {
    const limiter = production();
    const now = 0;
    for (let i = 0; i < SEND_BURST_CAPACITY; i++) {
      limiter.allow("alice", now);
    }
    expect(limiter.allow("alice", now)).toBe(false);
    expect(limiter.allow("alice", now)).toBe(false);
  });

  it("refills continuously at the sustained rate (1 token per 2s at 30/min)", () => {
    const limiter = production();
    const now = 0;
    for (let i = 0; i < SEND_BURST_CAPACITY; i++) {
      limiter.allow("alice", now);
    }
    // 1999ms: not yet a full token.
    expect(limiter.allow("alice", now + 1_999)).toBe(false);
    // 2000ms: exactly one token refilled (30/min = 1 per 2s).
    expect(limiter.allow("alice", now + 2_000)).toBe(true);
    expect(limiter.allow("alice", now + 2_000)).toBe(false);
  });

  it("caps the bucket at capacity after a long idle (no unbounded credit)", () => {
    const limiter = production();
    // Idle for an hour: the bucket refills to capacity, never beyond.
    expect(limiter.allow("alice", 3_600_000)).toBe(true);
    let allowed = 1;
    for (let i = 0; i < SEND_BURST_CAPACITY; i++) {
      if (limiter.allow("alice", 3_600_000)) allowed++;
    }
    expect(allowed).toBe(SEND_BURST_CAPACITY);
  });

  it("sustains exactly the configured rate over a long window", () => {
    const limiter = production();
    const start = 0;
    // Drain the burst first, then run 10 minutes at one send per
    // second: 30/min over 10 min = 300 sends, ±1 for boundary ticks.
    for (let i = 0; i < SEND_BURST_CAPACITY; i++) {
      limiter.allow("alice", start);
    }
    let allowed = 0;
    for (let second = 1; second <= 600; second++) {
      if (limiter.allow("alice", start + second * 1_000)) allowed++;
    }
    // 1 token/s offered vs 0.5 token/s granted → ~300, plus the
    // fractional leftover at the end. Assert the design's rate, not a
    // magic constant: within 2% of 300.
    expect(allowed).toBeGreaterThanOrEqual(294);
    expect(allowed).toBeLessThanOrEqual(306);
  });

  it("keys buckets per user — one user's burst never drains another's", () => {
    const limiter = production();
    const now = 0;
    for (let i = 0; i < SEND_BURST_CAPACITY; i++) {
      limiter.allow("alice", now);
    }
    expect(limiter.allow("alice", now)).toBe(false);
    // bob is untouched.
    expect(limiter.allow("bob", now)).toBe(true);
  });

  it("reset() clears all buckets", () => {
    const limiter = production();
    const now = 0;
    for (let i = 0; i < SEND_BURST_CAPACITY; i++) {
      limiter.allow("alice", now);
    }
    expect(limiter.allow("alice", now)).toBe(false);
    limiter.reset();
    expect(limiter.allow("alice", now)).toBe(true);
  });

  it("handles clock skew defensively (negative elapsed refills nothing, never crashes)", () => {
    const limiter = production();
    limiter.allow("alice", 10_000); // 9 tokens left, updatedAt 10_000
    // Clock jumps backwards: elapsed clamps to 0 — no negative refill,
    // no crash; the remaining tokens are still usable.
    expect(limiter.allow("alice", 0)).toBe(true);
    expect(limiter.allow("alice", 0)).toBe(true);
  });
});

describe("sendRateLimiter singleton", () => {
  it("is wired to the design's numbers and starts full per key", () => {
    const key = `singleton-test-${Date.now()}`;
    expect(sendRateLimiter.allow(key)).toBe(true);
    // Drain the rest of the burst.
    let drained = 1;
    while (sendRateLimiter.allow(key)) drained++;
    expect(drained).toBe(SEND_BURST_CAPACITY);
    expect(sendRateLimiter.allow(key)).toBe(false);
  });
});
