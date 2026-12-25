// Minimal async push queue — the bridge between the email fan-out
// registry (which pushes events synchronously from the sync engine's
// onEvent seam) and the `email.events.subscribe` SSE subscription (an
// async generator that pulls events one at a time). Step 6.4 stage S10
// (docs/step6-email-modernization-plan.md §6.2, §7 row S10).
//
// DELIBERATE DUPLICATE of features/chat/src/queue.ts (step 4 stage B,
// same semantics, same tests) — recorded decision: the module is 60
// lines of pure logic with no email-specific content, and the repo
// convention is duplication over cross-feature coupling (the S3/S4/S6
// fixture-duplication precedent; a shared home would mean a new package
// or editing the proven chat module). If the queue ever grows real
// logic, revisit — until then the two copies must stay identical.
//
// Semantics (recorded decisions, inherited verbatim from the chat copy):
// - Events pushed before the first `next()` are buffered (the
//   subscription registers with the hub BEFORE its replay query, so
//   events published during replay are queued, not lost).
// - `close()` completes the queue: a pending `next()` resolves done,
//   later `next()` calls resolve done immediately, and pushes are
//   dropped (the subscriber is gone).
// - Single-consumer by construction: the tRPC SSE producer iterates
//   the generator sequentially, so exactly one `next()` is ever
//   pending. A second concurrent `next()` would displace the first
//   pending resolver — not a supported usage.
//
// Pure module (no DB, no tRPC) — unit-tested in queue.test.ts (a copy
// of the chat suite, kept in sync with the duplication rule above).

export type EventQueue<T> = {
  /** Enqueue an event for the pending/next consumer. Dropped after close(). */
  push: (value: T) => void;
  /** Complete the queue (idempotent). */
  close: () => void;
  /** True once close() has run. */
  readonly closed: boolean;
  /** Async-iterable interface for `for await`. */
  [Symbol.asyncIterator]: () => AsyncIterator<T>;
  next: () => Promise<IteratorResult<T>>;
};

export function createEventQueue<T>(): EventQueue<T> {
  const buffer: T[] = [];
  let pending: ((result: IteratorResult<T>) => void) | undefined;
  let isClosed = false;

  const queue: EventQueue<T> = {
    push(value) {
      if (isClosed) return;
      const resolve = pending;
      if (resolve) {
        pending = undefined;
        resolve({ done: false, value });
        return;
      }
      buffer.push(value);
    },
    close() {
      if (isClosed) return;
      isClosed = true;
      const resolve = pending;
      if (resolve) {
        pending = undefined;
        resolve({ done: true, value: undefined });
      }
    },
    get closed() {
      return isClosed;
    },
    [Symbol.asyncIterator]() {
      return queue;
    },
    next(): Promise<IteratorResult<T>> {
      if (buffer.length > 0) {
        return Promise.resolve({ done: false, value: buffer.shift() as T });
      }
      if (isClosed) {
        return Promise.resolve({ done: true, value: undefined });
      }
      return new Promise((resolve) => {
        pending = resolve;
      });
    },
  };
  return queue;
}
