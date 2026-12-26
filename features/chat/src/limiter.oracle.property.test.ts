// limiter.oracle.property.test.ts — the token-bucket send-rate law as a
// PROPERTY over the whole clock space (step 4 stage B / PC35; design:
// docs/step4-ws-design.md §5.5 + decision log #8, and the module's own
// recorded decisions in src/limiter.ts). The fixture tests (limiter.test.ts)
// pin the documented corners; this oracle states the same law over generated
// (capacity, refillPerMs, call-sequence) histories and checks the pair against
// an independent model (ORC-002: the model imports no production code — the
// recurrence is written from the module's recorded decisions, which state the
// law uniquely, and the calibrations prove the check is falsifiable).
//
// The LAW is the token bucket exactly as documented: a fresh bucket starts
// FULL, refill is continuous and capped, a denial consumes nothing, and a
// backward clock never refills. Every bound below carries an inline authority.

import fc from "fast-check";

import {
  differs,
  oracleProperty,
  pass,
  type FixedHistory,
} from "@tanstack/oracles";

import { createRateLimiter } from "./limiter";

// ---------------------------------------------------------------------------
// The plan — the whole limiter configuration plus the call sequence.
// ---------------------------------------------------------------------------

type LimiterHistory = {
  capacity: number;
  refillPerMs: number;
  calls: ReadonlyArray<{ key: string; now: number }>;
};

// ---------------------------------------------------------------------------
// The model — an independent restatement of the documented token bucket.
// ORC-002: no production import. Each step cites the authority that states it.
// ---------------------------------------------------------------------------

type Bucket = { tokens: number; updatedAt: number };

/**
 * The documented recurrence, one step per allow():
 *  - a fresh bucket starts FULL (limiter.ts:15-16 "a fresh bucket starts FULL
 *    (capacity tokens) → the literal 'burst 10' is 10 immediate sends");
 *  - elapsed time refills continuously at refillPerMs (limiter.ts:16-17
 *    "refill is continuous (1 token per 2 s = 30/min sustained)"; design §5.5);
 *  - tokens are capped at capacity — "no unbounded credit" (limiter.test.ts:55
 *    pins it; limiter.ts:58 Math.min);
 *  - a backward clock refills nothing — elapsed clamped ≥ 0 (limiter.test.ts:107
 *    "negative elapsed refills nothing, never crashes");
 *  - a denial consumes nothing (limiter.ts:34-35 "Returns false (and consumes
 *    nothing) when the bucket is empty"); an accepted send costs exactly 1.
 */
function simulate(plan: LimiterHistory): boolean[] {
  const buckets = new Map<string, Bucket>();
  return plan.calls.map(({ key, now }) => {
    let bucket = buckets.get(key);
    if (bucket === undefined) {
      bucket = { tokens: plan.capacity, updatedAt: now };
      buckets.set(key, bucket);
    }
    const elapsed = Math.max(0, now - bucket.updatedAt);
    bucket.tokens = Math.min(
      plan.capacity,
      bucket.tokens + elapsed * plan.refillPerMs,
    );
    bucket.updatedAt = now;
    if (bucket.tokens < 1) return false;
    bucket.tokens -= 1;
    return true;
  });
}

// ---------------------------------------------------------------------------
// The grammar — the domain of legal limiter configurations and call sequences.
// ---------------------------------------------------------------------------

/**
 * capacity ∈ [1, 12]: the burst allowance is a small positive integer
 * (SEND_BURST_CAPACITY = 10, limiter.ts:28; the factory takes any positive
 * number). 1 exercises the drain-to-empty corner; 12 brackets production's 10.
 */
const capacityArb = fc.integer({ min: 1, max: 12 });

/**
 * refillPerMs ≥ 0: the sustained rate is non-negative (production
 * SEND_SUSTAINED_PER_MINUTE / 60_000 = 0.0005, limiter.ts:79). 0 is the legal
 * "never refills" corner; the production constant is pinned as a branch.
 * noNaN is REQUIRED (PC34's probe-nan: constrained fc.double still emits NaN
 * ~0.13% otherwise); ±Infinity is never emitted with bounds set.
 */
const refillPerMsArb = fc.oneof(
  fc.constant(30 / 60_000),
  fc.double({ min: 0, max: 1, noNaN: true }),
);

/**
 * calls: 1–40 allow() invocations over a small key space, timestamps in
 * [0, 100000] ms and NOT required to be monotonic — a backward jump is the
 * documented clock-skew corner (limiter.test.ts:107). Integer ms match the
 * injectable clock's Date.now() contract (limiter.ts:37 "now is injectable").
 */
const callsArb = fc.array(
  fc.record({
    key: fc.constantFrom("alice", "bob", "carol"),
    now: fc.integer({ min: 0, max: 100_000 }),
  }),
  { minLength: 1, maxLength: 40 },
);

const limiterHistory: fc.Arbitrary<LimiterHistory> = fc.record({
  capacity: capacityArb,
  refillPerMs: refillPerMsArb,
  calls: callsArb,
});

// ---------------------------------------------------------------------------
// Fixed histories — the documented corners the generated space may miss.
// ---------------------------------------------------------------------------

const PRODUCTION_REFILL = 30 / 60_000;

const fixed: ReadonlyArray<FixedHistory<LimiterHistory>> = [
  {
    name: "production burst 10 then deny",
    history: {
      capacity: 10,
      refillPerMs: PRODUCTION_REFILL,
      calls: Array.from({ length: 11 }, () => ({ key: "alice", now: 0 })),
    },
  },
  {
    name: "exact refill boundary (1999 deny, 2000 allow)",
    history: {
      capacity: 10,
      refillPerMs: PRODUCTION_REFILL,
      calls: [
        ...Array.from({ length: 10 }, () => ({ key: "alice", now: 0 })),
        { key: "alice", now: 1_999 },
        { key: "alice", now: 2_000 },
        { key: "alice", now: 2_000 },
      ],
    },
  },
  {
    name: "cap after a long idle (no unbounded credit)",
    history: {
      capacity: 10,
      refillPerMs: PRODUCTION_REFILL,
      calls: [
        // Drain the bucket, idle 60s (refill 0.0005/ms → 30 tokens), then flood:
        // the cap holds the refill at 10, so only 10 more succeed.
        ...Array.from({ length: 10 }, () => ({ key: "alice", now: 0 })),
        ...Array.from({ length: 11 }, () => ({ key: "alice", now: 60_000 })),
      ],
    },
  },
  {
    name: "backward clock refills nothing",
    history: {
      capacity: 5,
      refillPerMs: PRODUCTION_REFILL,
      calls: [
        { key: "alice", now: 10_000 },
        { key: "alice", now: 0 },
        { key: "alice", now: 0 },
      ],
    },
  },
  {
    name: "keys are isolated — one user's burst never drains another's",
    history: {
      capacity: 2,
      refillPerMs: PRODUCTION_REFILL,
      calls: [
        { key: "alice", now: 0 },
        { key: "alice", now: 0 },
        { key: "alice", now: 0 },
        { key: "bob", now: 0 },
        { key: "bob", now: 0 },
      ],
    },
  },
  {
    // Calibration target: drain, deny, then wait exactly one refill interval.
    // Model [true, false, true]; a denial that consumes yields [true, false, false].
    name: "drain-deny-wait",
    history: {
      capacity: 1,
      refillPerMs: PRODUCTION_REFILL,
      calls: [
        { key: "alice", now: 0 },
        { key: "alice", now: 0 },
        { key: "alice", now: 2_000 },
      ],
    },
  },
  {
    // Calibration target: idle long enough to overflow an uncapped bucket.
    // capacity 1, refill 0.0005/ms: 5000ms refills 2.5 → capped at 1.
    // Model [true, true, false]; an uncapped bucket yields [true, true, true].
    name: "idle-then-flood",
    history: {
      capacity: 1,
      refillPerMs: PRODUCTION_REFILL,
      calls: [
        { key: "alice", now: 0 },
        { key: "alice", now: 5_000 },
        { key: "alice", now: 5_000 },
      ],
    },
  },
];

// ---------------------------------------------------------------------------
// The oracle — law, model, driver, check, calibrations.
// ---------------------------------------------------------------------------

const TOKEN_BUCKET_LAW =
  "every allow() result equals the independently simulated token bucket";

/** Run a call sequence against any allow()-shaped limiter, returning results. */
function runCalls(
  calls: ReadonlyArray<{ key: string; now: number }>,
  allow: (key: string, now: number) => boolean,
): boolean[] {
  return calls.map(({ key, now }) => allow(key, now));
}

oracleProperty({
  id: "chat-send-rate-token-bucket",
  law: {
    statement:
      "For every limiter configuration (capacity ≥ 1, refillPerMs ≥ 0) and " +
      "every sequence of allow(key, now) calls (arbitrary keys, arbitrary " +
      "non-monotonic integer-ms timestamps): a fresh bucket starts FULL, so " +
      "the first `capacity` back-to-back allows at one instant all succeed and " +
      "the next fails; waiting T ms refills min(capacity, tokens + T·refillPerMs) " +
      "tokens, never exceeding capacity; a failed allow consumes nothing; and a " +
      "backward clock (now < last) refills nothing. Every result equals the " +
      "independent model's prediction.",
    authority:
      "src/limiter.ts recorded implementation decisions (fresh bucket starts " +
      "FULL; refill continuous 1 token/2s = 30/min; allow() synchronous with an " +
      "injectable clock; deny consumes nothing — limiter.ts:34-35 JSDoc) + " +
      "docs/step4-ws-design.md §5.5 (30/min sustained, burst 10) + decision log " +
      "#8; the corners pinned by src/limiter.test.ts (burst-then-deny, 1999/2000 " +
      "refill boundary, cap-after-idle, key isolation, clock skew).",
    limits:
      "Not established: reset() (test isolation / operational escape hatch, " +
      "limiter.ts:23-25 — covered by limiter.test.ts, not part of the app's " +
      "code paths); the production singleton sendRateLimiter's Date.now() wiring " +
      "(its numbers are this law's production branch; the injectable clock is " +
      "the testable surface); multi-tenant IP-based limiting (design §5.5 records " +
      "it out of scope); refillPerMs < 0 (undocumented — the rate is " +
      "non-negative).",
  },
  histories: {
    arbitrary: limiterHistory,
    runs: 50,
    fixedSeeds: [1],
    fixed,
  },
  model: (plan): { results: boolean[] } => ({ results: simulate(plan) }),
  driver: (plan, observe) => {
    const limiter = createRateLimiter({
      capacity: plan.capacity,
      refillPerMs: plan.refillPerMs,
    });
    observe("results", runCalls(plan.calls, limiter.allow));
  },
  check: (_plan, observations, expected) => {
    const actual = observations.find(
      (observation) => observation.checkpoint === "results",
    )?.value;
    return (
      differs("results", TOKEN_BUCKET_LAW, actual, expected.results) ?? pass
    );
  },
  calibrations: [
    {
      name: "a fresh bucket's first send is denied (fresh starts empty)",
      law: TOKEN_BUCKET_LAW,
      history: { fixed: "production burst 10 then deny" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "results") return observation;
          const results = observation.value as boolean[];
          if (results.length === 0 || results[0] !== true) return observation;
          const mutated = [...results];
          mutated[0] = false;
          return { ...observation, value: mutated };
        }),
    },
    {
      name: "a denial consumes a token (limiter.ts:34-35 violated)",
      law: TOKEN_BUCKET_LAW,
      history: { fixed: "drain-deny-wait" },
      driver: (plan, observe) => {
        const buckets = new Map<string, Bucket>();
        const results = plan.calls.map(({ key, now }) => {
          let bucket = buckets.get(key);
          if (bucket === undefined) {
            bucket = { tokens: plan.capacity, updatedAt: now };
            buckets.set(key, bucket);
          }
          const elapsed = Math.max(0, now - bucket.updatedAt);
          bucket.tokens = Math.min(
            plan.capacity,
            bucket.tokens + elapsed * plan.refillPerMs,
          );
          bucket.updatedAt = now;
          if (bucket.tokens < 1) {
            bucket.tokens -= 1; // BUG: a denial must consume nothing
            return false;
          }
          bucket.tokens -= 1;
          return true;
        });
        observe("results", results);
      },
    },
    {
      name: "refill is unbounded — no capacity cap (limiter.test.ts:55 violated)",
      law: TOKEN_BUCKET_LAW,
      history: { fixed: "idle-then-flood" },
      driver: (plan, observe) => {
        const buckets = new Map<string, Bucket>();
        const results = plan.calls.map(({ key, now }) => {
          let bucket = buckets.get(key);
          if (bucket === undefined) {
            bucket = { tokens: plan.capacity, updatedAt: now };
            buckets.set(key, bucket);
          }
          const elapsed = Math.max(0, now - bucket.updatedAt);
          bucket.tokens = bucket.tokens + elapsed * plan.refillPerMs; // BUG: no cap
          bucket.updatedAt = now;
          if (bucket.tokens < 1) return false;
          bucket.tokens -= 1;
          return true;
        });
        observe("results", results);
      },
    },
    {
      name: "a backward clock refills (clock-skew clamp removed)",
      law: TOKEN_BUCKET_LAW,
      history: { fixed: "backward clock refills nothing" },
      driver: (plan, observe) => {
        const buckets = new Map<string, Bucket>();
        const results = plan.calls.map(({ key, now }) => {
          let bucket = buckets.get(key);
          if (bucket === undefined) {
            bucket = { tokens: plan.capacity, updatedAt: now };
            buckets.set(key, bucket);
          }
          const elapsed = now - bucket.updatedAt; // BUG: no Math.max(0, …)
          bucket.tokens = Math.min(
            plan.capacity,
            bucket.tokens + elapsed * plan.refillPerMs,
          );
          bucket.updatedAt = now;
          if (bucket.tokens < 1) return false;
          bucket.tokens -= 1;
          return true;
        });
        observe("results", results);
      },
    },
  ],
  owns: ["src/limiter.ts"],
});
