// Offline unit tests for the email async push queue (step 6.4 stage
// S10). The queue bridges the fan-out registry (synchronous pushes from
// the sync engine's onEvent seam) and the SSE subscription generator
// (sequential pulls) — see queue.ts for the recorded semantics. No DB,
// no tRPC.
//
// KEPT IN SYNC with features/chat/src/queue.test.ts (the queue module
// is a deliberate duplicate — queue.ts's recorded decision; if the chat
// copy changes, this one changes with it).
import { describe, expect, it } from "vitest";

import { createEventQueue } from "./queue";

describe("createEventQueue", () => {
  it("buffers events pushed before the first next()", async () => {
    const queue = createEventQueue<number>();
    queue.push(1);
    queue.push(2);
    expect((await queue.next()).value).toBe(1);
    expect((await queue.next()).value).toBe(2);
  });

  it("resolves a pending next() with the next pushed event", async () => {
    const queue = createEventQueue<string>();
    const pending = queue.next(); // nothing buffered yet
    queue.push("live");
    expect(await pending).toEqual({ done: false, value: "live" });
  });

  it("preserves push order across buffered and pending pushes", async () => {
    const queue = createEventQueue<number>();
    queue.push(1);
    const pending = queue.next(); // takes 1 from the buffer immediately
    expect(await pending).toEqual({ done: false, value: 1 });
    queue.push(2);
    queue.push(3);
    expect((await queue.next()).value).toBe(2);
    expect((await queue.next()).value).toBe(3);
  });

  it("close() resolves a pending next() as done", async () => {
    const queue = createEventQueue<number>();
    const pending = queue.next();
    queue.close();
    expect(await pending).toEqual({ done: true, value: undefined });
    expect(queue.closed).toBe(true);
  });

  it("next() after close() is done immediately", async () => {
    const queue = createEventQueue<number>();
    queue.close();
    expect(await queue.next()).toEqual({ done: true, value: undefined });
  });

  it("drops pushes after close()", async () => {
    const queue = createEventQueue<number>();
    queue.close();
    queue.push(99); // must not resurrect the queue
    expect(await queue.next()).toEqual({ done: true, value: undefined });
  });

  it("close() is idempotent", async () => {
    const queue = createEventQueue<number>();
    queue.close();
    queue.close();
    expect(queue.closed).toBe(true);
  });

  it("works with for await until closed", async () => {
    const queue = createEventQueue<string>();
    const collected: string[] = [];
    const consumer = (async () => {
      for await (const event of queue) {
        collected.push(event);
        if (collected.length === 3) queue.close();
      }
    })();
    queue.push("a");
    queue.push("b");
    queue.push("c");
    await consumer;
    expect(collected).toEqual(["a", "b", "c"]);
  });

  it("ends a for await loop when closed while waiting", async () => {
    const queue = createEventQueue<string>();
    const collected: string[] = [];
    const consumer = (async () => {
      for await (const event of queue) collected.push(event);
    })();
    queue.push("only");
    // Give the consumer a turn to take "only", then close while it
    // waits for the next one.
    await Promise.resolve();
    queue.close();
    await consumer;
    expect(collected).toEqual(["only"]);
  });
});
