// Minimal async push queue — the bridge between the chat fan-out
// registry (which pushes events synchronously from mutations) and the
// `chat.events.subscribe` SSE subscription (an async generator that
// pulls events one at a time). Step 4 stage B, docs/step4-ws-design.md
// §5.3 (the registry) / §4 (connection lifecycle).
//
// Semantics (recorded decisions):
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
// Pure module (no DB, no tRPC) — unit-tested in queue.test.ts.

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
