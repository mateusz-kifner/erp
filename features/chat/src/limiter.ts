// Per-user send rate limiter (step 4 stage B) — docs/step4-ws-design.md
// §5.5 + decision log #8: a lightweight, in-process, per-user token
// bucket on `chat.messages.send` — 30 messages/min sustained, burst 10
// → TRPCError TOO_MANY_REQUESTS (code exists in the pinned tRPC
// 11.37.2). Module singleton in this package, same home as the fan-out
// registry (design §5.5).
//
// Rationale carried from the design: the only abuse surface is one
// session-authenticated internal endpoint; zod size caps bound payload
// cost; there are no sockets to cap (each "connection" is one HTTP
// stream). No IP-based machinery. If chat ever becomes multi-tenant-
// exposed, revisit with a proper limiter (recorded in §5.5).
//
// Recorded implementation decisions:
// - Token bucket semantics: a fresh bucket starts FULL (capacity
//   tokens) → the literal "burst 10" is 10 immediate sends; refill is
//   continuous (1 token per 2 s = 30/min sustained).
// - `allow()` is synchronous with an injectable clock — pure logic,
//   unit-tested in limiter.test.ts without timers.
// - Buckets are never swept: the key space is the employee table of a
//   single-node internal ERP (bounded, tiny). Recorded for the same
//   "revisit if multi-tenant" note above.
// - `reset()` exists for the gated integration suite (the singleton is
//   shared across tests in one process) — not part of the app's code
//   paths.

/** Burst capacity: how many sends a user may make back-to-back. */
export const SEND_BURST_CAPACITY = 10;
/** Sustained rate: sends per minute once the bucket is drained. */
export const SEND_SUSTAINED_PER_MINUTE = 30;

export type RateLimiter = {
  /**
   * Try to consume one token for `key`. Returns false (and consumes
   * nothing) when the bucket is empty. `now` is injectable for tests.
   */
  allow: (key: string, now?: number) => boolean;
  /** Drop all buckets (test isolation; also an operational escape hatch). */
  reset: () => void;
};

export function createRateLimiter(options: {
  capacity: number;
  /** Tokens added per millisecond (continuous refill). */
  refillPerMs: number;
}): RateLimiter {
  const buckets = new Map<string, { tokens: number; updatedAt: number }>();

  return {
    allow(key, now = Date.now()) {
      let bucket = buckets.get(key);
      if (!bucket) {
        // A fresh bucket starts full — the burst allowance.
        bucket = { tokens: options.capacity, updatedAt: now };
        buckets.set(key, bucket);
      }
      const elapsed = Math.max(0, now - bucket.updatedAt);
      bucket.tokens = Math.min(
        options.capacity,
        bucket.tokens + elapsed * options.refillPerMs,
      );
      bucket.updatedAt = now;
      if (bucket.tokens < 1) return false;
      bucket.tokens -= 1;
      return true;
    },
    reset() {
      buckets.clear();
    },
  };
}

/**
 * The production singleton wired to `chat.messages.send` (design §5.5:
 * 30/min sustained, burst 10).
 */
export const sendRateLimiter = createRateLimiter({
  capacity: SEND_BURST_CAPACITY,
  refillPerMs: SEND_SUSTAINED_PER_MINUTE / 60_000,
});
