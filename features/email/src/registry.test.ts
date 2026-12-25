// Offline unit tests for the email fan-out registry (step 6.4 stage
// S10, docs/step6-email-modernization-plan.md §6.2/§7 row S10). The
// hub logic runs against FAKE dependency functions — no database, no
// tRPC (the chat registry.test.ts pattern). The DB-backed singleton
// (`emailEventHub`) is covered by the gated integration suite
// (events.integration.test.ts); the wire-level proofs are in
// /home/tyfon/ERP_ARTIFACTS/step6-email-s10-report.md.
import { describe, expect, it, vi } from "vitest";

import type { SyncEvent } from "./imap/sync";
import { createEmailEventHub } from "./registry";

type FakeDeps = {
  /** credentialId → assigned user ids. */
  assignments: Map<number, string[]>;
  /** How often the dep was called (fast-path assertions). */
  calls: number;
  /**
   * When set, the FIRST dep call blocks until this promise resolves
   * (serialization proof — later calls run immediately).
   */
  gate?: Promise<void>;
  fail?: boolean;
};

function makeDeps(): FakeDeps {
  return { assignments: new Map(), calls: 0 };
}

function makeHub(deps: FakeDeps) {
  return createEmailEventHub({
    employeesOfCredential: async (credentialId) => {
      deps.calls++;
      if (deps.gate && deps.calls === 1) await deps.gate;
      if (deps.fail) throw new Error("db down");
      return deps.assignments.get(credentialId) ?? [];
    },
  });
}

const newMail = (
  credentialId: number,
  messageId: number,
  uid = 1,
): SyncEvent => ({
  type: "new-mail",
  credentialId,
  mailbox: "INBOX",
  messageId,
  uid,
});

const syncDone = (credentialId: number): SyncEvent => ({
  type: "sync-done",
  credentialId,
  mailbox: "INBOX",
  lastUid: 3,
  newMessages: 1,
  processed: 1,
  lastSyncedAt: new Date(),
});

/** Collects everything a subscriber's push function receives. */
function sink() {
  const events: SyncEvent[] = [];
  return {
    events,
    push: (event: SyncEvent) => {
      events.push(event);
    },
  };
}

describe("email fan-out registry", () => {
  it("delivers published events to the assigned user's registrations", async () => {
    const deps = makeDeps();
    deps.assignments.set(7, ["alice", "bob"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    const bobSink = sink();
    hub.register("alice", undefined, aliceSink.push);
    hub.register("bob", undefined, bobSink.push);

    await hub.publish(newMail(7, 101));

    expect(aliceSink.events).toHaveLength(1);
    expect(bobSink.events).toHaveLength(1);
    expect(aliceSink.events[0]).toMatchObject({
      type: "new-mail",
      messageId: 101,
    });
  });

  it("scope filter: a registration scoped to another credential sees nothing", async () => {
    const deps = makeDeps();
    // bob is assigned to BOTH credentials — only the scope filter can
    // keep credential-7 events away from his credential-8 registration.
    deps.assignments.set(7, ["alice", "bob"]);
    deps.assignments.set(8, ["bob"]);
    const hub = makeHub(deps);
    const scopedSink = sink();
    hub.register("bob", 8, scopedSink.push);

    await hub.publish(newMail(7, 101));
    expect(scopedSink.events).toHaveLength(0);

    await hub.publish(newMail(8, 102));
    expect(scopedSink.events).toHaveLength(1);
    expect(scopedSink.events[0]).toMatchObject({ messageId: 102 });
  });

  it("assignment filter: an unscoped registration never sees a foreign credential", async () => {
    const deps = makeDeps();
    deps.assignments.set(7, ["alice"]);
    const hub = makeHub(deps);
    const bobSink = sink(); // bob is assigned to NOTHING
    hub.register("bob", undefined, bobSink.push);

    await hub.publish(newMail(7, 101));
    expect(bobSink.events).toHaveLength(0);
  });

  it("fresh lookups reach subscribers assigned AFTER they connected", async () => {
    // The chat publish-time-lookup decision: bob subscribes while
    // unassigned, THEN gets the assignment — his next event flows
    // without reconnecting.
    const deps = makeDeps();
    const hub = makeHub(deps);
    const bobSink = sink();
    hub.register("bob", undefined, bobSink.push);

    await hub.publish(newMail(7, 101));
    expect(bobSink.events).toHaveLength(0);

    deps.assignments.set(7, ["bob"]);
    await hub.publish(newMail(7, 102));
    expect(bobSink.events).toHaveLength(1);
    expect(bobSink.events[0]).toMatchObject({ messageId: 102 });
  });

  it("fast path: zero live subscribers means zero DB reads", async () => {
    const deps = makeDeps();
    const hub = makeHub(deps);

    await hub.publish(newMail(7, 101));
    expect(deps.calls).toBe(0);

    const unregister = hub.register("alice", undefined, () => {});
    await hub.publish(newMail(7, 102));
    expect(deps.calls).toBe(1);

    unregister();
    await hub.publish(newMail(7, 103));
    expect(deps.calls).toBe(1); // the map emptied — fast path again
  });

  it("publish is serialized: a slow lookup cannot reorder delivery", async () => {
    const deps = makeDeps();
    deps.assignments.set(7, ["alice"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    hub.register("alice", undefined, aliceSink.push);

    // The first publish blocks on the gate; the second queues behind
    // it. Unserialized delivery would let the ungated second event win
    // (its lookup resolves immediately).
    let releaseGate: () => void = () => {};
    deps.gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });

    const first = hub.publish(syncDone(7));
    const second = hub.publish(newMail(7, 101));
    // Several turns: an unserialized second publish would have been
    // delivered by now; the gated one cannot be.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(aliceSink.events).toHaveLength(0);

    releaseGate();
    await Promise.all([first, second]);
    expect(aliceSink.events.map((e) => e.type)).toEqual([
      "sync-done",
      "new-mail",
    ]);
  });

  it("a failing lookup is logged, never thrown — later publishes still flow", async () => {
    const deps = makeDeps();
    deps.assignments.set(7, ["alice"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    hub.register("alice", undefined, aliceSink.push);

    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      deps.fail = true;
      await expect(hub.publish(newMail(7, 101))).resolves.toBeUndefined();
      expect(errorSpy).toHaveBeenCalled();

      deps.fail = false;
      await hub.publish(newMail(7, 102));
      expect(aliceSink.events).toHaveLength(1);
      expect(aliceSink.events[0]).toMatchObject({ messageId: 102 });
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("unregister is idempotent and empties the subscriber map", async () => {
    const deps = makeDeps();
    deps.assignments.set(7, ["alice"]);
    const hub = makeHub(deps);
    const first = sink();
    const second = sink();

    const unregisterFirst = hub.register("alice", undefined, first.push);
    const unregisterSecond = hub.register("alice", 8, second.push);
    expect(hub.subscriberCount()).toBe(2);

    unregisterFirst();
    unregisterFirst(); // idempotent — must not touch the other registration
    expect(hub.subscriberCount()).toBe(1);

    await hub.publish(newMail(7, 101));
    expect(first.events).toHaveLength(0);
    expect(second.events).toHaveLength(0); // scoped to 8 — filtered

    unregisterSecond();
    expect(hub.subscriberCount()).toBe(0);
    expect(deps.calls).toBe(1); // the one publish above ran the lookup

    await hub.publish(newMail(7, 102));
    expect(deps.calls).toBe(1); // empty map — fast path again
  });
});