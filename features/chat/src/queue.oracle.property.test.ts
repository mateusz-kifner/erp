// queue.oracle.property.test.ts — the async push-queue law as a PROPERTY over
// generated (push / next / close) operation sequences (step 4 stage B / PC35;
// design: docs/step4-ws-design.md §5.3 registry / §4 lifecycle, and the
// module's own recorded decisions in src/queue.ts). The fixture tests
// (queue.test.ts) pin the documented corners; this oracle states the same law
// over generated single-consumer operation histories and checks the pair
// against an independent model (ORC-002: the model imports no production code —
// the semantics are written from the recorded decisions, which state the law
// uniquely, and the calibrations prove the check is falsifiable).
//
// The LAW is the queue exactly as documented: FIFO delivery of accepted
// pushes, buffering before the first pull, a pending pull resolved by the next
// push or by close(), and close() completing the queue (drops later pushes,
// idempotent). Every bound below carries an inline authority.

import fc from "fast-check";

import {
  differs,
  oracleProperty,
  pass,
  type FixedHistory,
} from "@tanstack/oracles";

import { createEventQueue } from "./queue";

// ---------------------------------------------------------------------------
// The plan — a single-consumer sequence of queue operations.
// ---------------------------------------------------------------------------

// One operation. `value` is meaningful only for push; next/close carry 0 so
// every op is a uniform record over primitive leaves (the take-back contract
// rejects fc.constant over objects — build objects with fc.record over
// primitive leaves).
type QueueOp = {
  kind: "push" | "next" | "close";
  value: number;
};

// The history IS the operation sequence (no object wrapper, so the arbitrary
// needs no .map/unmapper — the take-back contract is satisfied structurally).
type QueueHistory = ReadonlyArray<QueueOp>;

// ---------------------------------------------------------------------------
// The model — an independent restatement of the documented queue.
// ORC-002: no production import. Each step cites the authority that states it.
// ---------------------------------------------------------------------------

type Consumed = { done: boolean; value: number | undefined };

/**
 * The documented semantics, one step per op (a trailing close is appended by
 * both model and driver so a dangling pending pull always resolves):
 *  - push before any pull is buffered (queue.ts:8-10 "Events pushed before the
 *    first next() are buffered"; queue.test.ts:10-16);
 *  - push with a pending pull resolves that pull with the value (queue.ts:41-46;
 *    queue.test.ts:18-23 "resolves a pending next() with the next pushed event");
 *  - push after close is dropped (queue.ts:12-13 "pushes are dropped (the
 *    subscriber is gone)"; queue.ts:40; queue.test.ts:50-55);
 *  - next() drains the buffer FIFO first (queue.ts:34 buffer array, shift at
 *    :66; queue.test.ts:10-34 preserves push order);
 *  - next() on an empty, open queue waits (pending) — queue.ts:71-74;
 *  - next() on an empty, closed queue is done (queue.ts:68-70; queue.test.ts:44-48
 *    "next() after close() is done immediately");
 *  - close() resolves a pending pull as done and is idempotent (queue.ts:49-57;
 *    queue.test.ts:36-42, 57-62);
 *  - close() does NOT clear the buffer: a next() after close drains the values
 *    already accepted before reporting done. This is the intended graceful
 *    drain — router.ts:584-587 registers with the hub BEFORE the replay query
 *    so "events published during replay are queued, not lost" (at-least-once,
 *    §2.4); discarding them on abort would drop legitimately-accepted events.
 *    The queue.ts:11-12 "later next() calls resolve done immediately" phrasing
 *    describes the empty-buffer case (the only case router.ts can reach at
 *    close: abort runs the generator's finally → close without a drained buffer).
 */
function simulate(ops: ReadonlyArray<QueueOp>): Consumed[] {
  const buffer: number[] = [];
  let closed = false;
  const results: Array<Consumed | undefined> = [];
  let pendingIndex: number | undefined;

  for (const op of ops) {
    if (op.kind === "push") {
      if (closed) continue; // dropped (queue.ts:40)
      if (pendingIndex !== undefined) {
        results[pendingIndex] = { done: false, value: op.value };
        pendingIndex = undefined;
      } else {
        buffer.push(op.value);
      }
      continue;
    }
    if (op.kind === "next") {
      if (buffer.length > 0) {
        results.push({ done: false, value: buffer.shift() as number });
      } else if (closed) {
        results.push({ done: true, value: undefined });
      } else {
        results.push(undefined); // pending placeholder
        pendingIndex = results.length - 1;
      }
      continue;
    }
    // close
    if (closed) continue; // idempotent (queue.ts:50)
    closed = true;
    if (pendingIndex !== undefined) {
      results[pendingIndex] = { done: true, value: undefined };
      pendingIndex = undefined;
    }
  }
  return results as Consumed[];
}

/**
 * Single-consumer validity: the tRPC SSE producer iterates the generator
 * sequentially, so "exactly one next() is ever pending" (queue.ts:14-17). A
 * second concurrent next() on an empty, open queue would displace the first
 * pending resolver — out of contract, so generated histories never contain it.
 */
function isSingleConsumer(ops: ReadonlyArray<QueueOp>): boolean {
  let buffered = 0;
  let closed = false;
  let pending = false;
  for (const op of ops) {
    if (op.kind === "push") {
      if (closed) continue;
      if (pending) pending = false;
      else buffered += 1;
    } else if (op.kind === "next") {
      if (buffered > 0) buffered -= 1;
      else if (!closed) {
        if (pending) return false; // second concurrent next — unsupported
        pending = true;
      }
    } else {
      if (closed) continue;
      closed = true;
      if (pending) pending = false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// The grammar — the domain of legal single-consumer operation sequences.
// ---------------------------------------------------------------------------

const opArb: fc.Arbitrary<QueueOp> = fc.record({
  kind: fc.constantFrom("push" as const, "next" as const, "close" as const),
  // push values in [0, 1000]; every fixed-history value below is in range so
  // the arbitrary can take them back.
  value: fc.integer({ min: 0, max: 1000 }),
});

const queueHistory: fc.Arbitrary<QueueHistory> = fc
  .array(opArb, { minLength: 0, maxLength: 24 })
  .filter(isSingleConsumer);

// ---------------------------------------------------------------------------
// Fixed histories — the documented corners the generated space may miss.
// Each mirrors a queue.test.ts fixture (the pinned-corner authority).
// ---------------------------------------------------------------------------

const fixed: ReadonlyArray<FixedHistory<QueueHistory>> = [
  {
    name: "buffers events pushed before the first next()",
    history: [
      { kind: "push", value: 1 },
      { kind: "push", value: 2 },
      { kind: "next", value: 0 },
      { kind: "next", value: 0 },
    ],
  },
  {
    name: "resolves a pending next() with the next pushed event",
    history: [
      { kind: "next", value: 0 },
      { kind: "push", value: 7 },
    ],
  },
  {
    name: "preserves push order across buffered and pending pushes",
    history: [
      { kind: "push", value: 1 },
      { kind: "next", value: 0 },
      { kind: "push", value: 2 },
      { kind: "push", value: 3 },
      { kind: "next", value: 0 },
      { kind: "next", value: 0 },
    ],
  },
  {
    name: "close() resolves a pending next() as done",
    history: [
      { kind: "next", value: 0 },
      { kind: "close", value: 0 },
    ],
  },
  {
    name: "next() after close() is done immediately",
    history: [
      { kind: "close", value: 0 },
      { kind: "next", value: 0 },
    ],
  },
  {
    name: "drops pushes after close()",
    history: [
      { kind: "close", value: 0 },
      { kind: "push", value: 99 },
      { kind: "next", value: 0 },
    ],
  },
  {
    name: "close() drains already-accepted values before done (graceful drain)",
    history: [
      { kind: "push", value: 1 },
      { kind: "push", value: 2 },
      { kind: "close", value: 0 },
      { kind: "next", value: 0 },
      { kind: "next", value: 0 },
      { kind: "next", value: 0 },
    ],
  },
  {
    name: "a dangling pending pull is resolved done by the trailing close",
    history: [{ kind: "next", value: 0 }],
  },
];

// ---------------------------------------------------------------------------
// The oracle — law, model, driver, check, calibrations.
// ---------------------------------------------------------------------------

const QUEUE_LAW =
  "every next() result equals the independently simulated queue";

oracleProperty({
  id: "chat-event-queue-fifo",
  law: {
    statement:
      "For every single-consumer sequence of push/next/close operations: " +
      "accepted pushes are delivered to next() in FIFO order; a push before " +
      "any pull is buffered and delivered; a push while a pull is pending " +
      "resolves that pull with the pushed value; a next() on an empty, open " +
      "queue waits and is resolved by the next push (with that value) or by " +
      "close() (as done); close() completes the queue — it resolves a pending " +
      "pull as done, drops all later pushes, and is idempotent; a next() after " +
      "close() drains any values already accepted, then reports done. Every " +
      "next() result equals the independent model's prediction.",
    authority:
      "src/queue.ts recorded decisions (header lines 7-17: buffer-before-first-" +
      "next; close() completes the queue — pending resolves done, later pushes " +
      "dropped, idempotent; single-consumer by construction) + the corners " +
      "pinned by src/queue.test.ts (buffer-then-drain, pending+push, order " +
      "across buffered/pending, pending+close, next-after-close, drops-after-" +
      "close, idempotent close, for-await-until-closed) + router.ts:584-587 " +
      "(register before the replay query so events published during replay are " +
      "queued, not lost — the graceful-drain authority for close-with-buffered-" +
      "values) + docs/step4-ws-design.md §5.3/§4.",
    limits:
      "Not established: a second CONCURRENT next() on an empty, open queue " +
      "(displaces the first pending resolver — explicitly unsupported, " +
      "queue.ts:14-17, so generated histories exclude it); the header's " +
      "'later next() calls resolve done immediately' (queue.ts:11-12) describes " +
      "the empty-buffer case — with a non-empty buffer the implementation " +
      "drains first, which router.ts:584-587 requires so replay-window events " +
      "are not lost (recorded as intended, not fixed); the registry that pushes " +
      "and the SSE generator that pulls are separate modules (this oracle tests " +
      "the pure bridge only); multi-consumer or broadcast semantics (the queue " +
      "is single-subscriber by design).",
  },
  histories: {
    arbitrary: queueHistory,
    runs: 60,
    fixedSeeds: [1],
    fixed,
  },
  model: (plan): { results: Consumed[] } => ({
    results: simulate([...plan, { kind: "close", value: 0 }]),
  }),
  driver: (plan, observe) => {
    const queue = createEventQueue<number>();
    const ops = [...plan, { kind: "close" as const, value: 0 }];
    const pulls: Array<Promise<IteratorResult<number>>> = [];
    for (const op of ops) {
      if (op.kind === "push") queue.push(op.value);
      else if (op.kind === "close") queue.close();
      else pulls.push(queue.next());
    }
    // All pushes/closes above are synchronous, so every pending pull is
    // resolved by the time the loop ends; awaiting collects the results in
    // next()-call order.
    return Promise.all(pulls).then((results) => {
      observe(
        "results",
        results.map((r) =>
          r.done
            ? { done: true, value: undefined }
            : { done: false, value: (r as IteratorYieldResult<number>).value },
        ),
      );
    });
  },
  check: (_plan, observations, expected) => {
    const actual = observations.find(
      (observation) => observation.checkpoint === "results",
    )?.value;
    return differs("results", QUEUE_LAW, actual, expected.results) ?? pass;
  },
  calibrations: [
    {
      name: "delivery is LIFO, not FIFO (queue.test.ts:10-34 violated)",
      law: QUEUE_LAW,
      history: { fixed: "buffers events pushed before the first next()" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "results") return observation;
          const results = observation.value as Consumed[];
          // Reverse the delivered values (keep done flags in place).
          const values = results.map((r) => r.value);
          values.reverse();
          return {
            ...observation,
            value: results.map((r, i) => ({ ...r, value: values[i] })),
          };
        }),
    },
    {
      name: "close() does not resolve a pending pull (queue.ts:52-56 violated)",
      law: QUEUE_LAW,
      history: { fixed: "close() resolves a pending next() as done" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "results") return observation;
          const results = observation.value as Consumed[];
          // A pending pull left unresolved would never be done; simulate the
          // bug by flipping the done result back to a (never-delivered) value.
          return {
            ...observation,
            value: results.map((r) => (r.done ? { done: false, value: -1 } : r)),
          };
        }),
    },
    {
      name: "pushes after close resurrect the queue (queue.ts:40 violated)",
      law: QUEUE_LAW,
      history: { fixed: "drops pushes after close()" },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "results") return observation;
          const results = observation.value as Consumed[];
          // The dropped push(99) is wrongly delivered instead of done.
          return {
            ...observation,
            value: results.map((r) => (r.done ? { done: false, value: 99 } : r)),
          };
        }),
    },
    {
      name: "close() discards accepted values (graceful drain removed)",
      law: QUEUE_LAW,
      history: {
        fixed:
          "close() drains already-accepted values before done (graceful drain)",
      },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "results") return observation;
          // close-with-buffer should drain 1, 2 then done; the corruption
          // discards the buffer so every pull is done.
          return {
            ...observation,
            value: (observation.value as Consumed[]).map(() => ({
              done: true,
              value: undefined,
            })),
          };
        }),
    },
  ],
  owns: ["src/queue.ts"],
});
