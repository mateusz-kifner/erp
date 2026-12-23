// Offline unit tests for the chat fan-out registry (step 4 stage B,
// design §5.3). The hub logic runs against FAKE dependency functions —
// no database, no tRPC. The DB-backed singleton (`chatEventHub`) is
// covered by the gated integration suite
// (events.integration.test.ts); the wire-level proofs are in
// /home/tyfon/ERP_ARTIFACTS/step4-stage-b-report.md.
import { describe, expect, it, vi } from "vitest";

import { createChatEventHub, type ChatEvent } from "./registry";
import type { ChatConversationRow, ChatMessageRow } from "./registry";

type FakeDeps = {
  participants: Map<number, string[]>;
  contacts: Map<string, string[]>;
  /** How often each dep was called (fast-path assertions). */
  participantsCalls: number;
  contactsCalls: number;
  failParticipants?: boolean;
  failContacts?: boolean;
};

function makeDeps(): FakeDeps {
  return {
    participants: new Map(),
    contacts: new Map(),
    participantsCalls: 0,
    contactsCalls: 0,
  };
}

function makeHub(deps: FakeDeps) {
  return createChatEventHub({
    participantsOfConversation: async (conversationId) => {
      deps.participantsCalls++;
      if (deps.failParticipants) throw new Error("db down");
      return deps.participants.get(conversationId) ?? [];
    },
    contactsOf: async (userId) => {
      deps.contactsCalls++;
      if (deps.failContacts) throw new Error("db down");
      return deps.contacts.get(userId) ?? [];
    },
  });
}

const message = (id: number, conversationId: number, senderId: string) =>
  ({
    id,
    conversationId,
    senderId,
    body: `m${id}`,
  }) as ChatMessageRow;

const conversation = (id: number) =>
  ({ id, kind: "dm", title: null, dmKey: null }) as ChatConversationRow;

/** Collects everything a subscriber's push function receives. */
function sink() {
  const events: ChatEvent[] = [];
  return {
    events,
    push: (event: ChatEvent) => {
      events.push(event);
    },
  };
}

/**
 * Let fire-and-forget presence deliveries settle: the fake deps resolve
 * immediately, so the whole delivery chain is pure microtasks — one
 * macrotask turn flushes them deterministically.
 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

describe("chat fan-out registry", () => {
  it("delivers published events to the registered push functions", async () => {
    const deps = makeDeps();
    deps.participants.set(7, ["alice", "bob"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    const bobSink = sink();
    hub.register("alice", aliceSink.push);
    hub.register("bob", bobSink.push);

    await hub.publishMessage(message(1, 7, "alice"));
    expect(aliceSink.events).toHaveLength(1);
    expect(bobSink.events).toHaveLength(1);
    expect(aliceSink.events[0]).toMatchObject({
      type: "message",
      conversationId: 7,
    });
  });

  it("includes the sender in the fan-out (clients dedupe by id)", async () => {
    const deps = makeDeps();
    deps.participants.set(7, ["alice", "bob"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    hub.register("alice", aliceSink.push);

    await hub.publishMessage(message(1, 7, "alice"));
    expect(aliceSink.events).toHaveLength(1);
    expect(aliceSink.events[0]).toMatchObject({
      type: "message",
      message: { id: 1, senderId: "alice" },
    });
  });

  it("does not deliver to users outside the conversation", async () => {
    const deps = makeDeps();
    deps.participants.set(7, ["alice", "bob"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    const carolSink = sink(); // employee, but NOT a participant
    hub.register("alice", aliceSink.push);
    hub.register("carol", carolSink.push);

    await hub.publishMessage(message(1, 7, "alice"));
    expect(aliceSink.events).toHaveLength(1);
    expect(carolSink.events).toHaveLength(0);
  });

  it("fast path: with zero subscribers, no dependency query runs", async () => {
    const deps = makeDeps();
    const hub = makeHub(deps);
    await hub.publishMessage(message(1, 7, "alice"));
    await hub.publishConversation(conversation(7));
    expect(deps.participantsCalls).toBe(0);
    expect(deps.contactsCalls).toBe(0);
  });

  it("publishes conversation events to the new conversation's participants", async () => {
    const deps = makeDeps();
    deps.participants.set(9, ["alice", "bob", "carol"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    const bobSink = sink();
    const daveSink = sink(); // not a participant
    hub.register("alice", aliceSink.push);
    hub.register("bob", bobSink.push);
    hub.register("dave", daveSink.push);

    await hub.publishConversation(conversation(9));
    expect(aliceSink.events).toHaveLength(1);
    expect(bobSink.events).toHaveLength(1);
    expect(daveSink.events).toHaveLength(0);
    expect(aliceSink.events[0]).toMatchObject({
      type: "conversation",
      conversation: { id: 9 },
    });
  });

  it("first subscription fires an online transition to contacts only", async () => {
    const deps = makeDeps();
    deps.contacts.set("bob", ["alice"]); // alice is bob's contact
    deps.contacts.set("alice", ["bob"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    const daveSink = sink(); // employee sharing no conversation with bob
    hub.register("alice", aliceSink.push);
    hub.register("dave", daveSink.push);

    const unregisterBob = hub.register("bob", sink().push);
    await settle();
    expect(aliceSink.events).toEqual([
      { type: "presence", kind: "update", userId: "bob", online: true },
    ]);
    expect(daveSink.events).toHaveLength(0);
    expect(hub.isOnline("bob")).toBe(true);
    unregisterBob();
  });

  it("a second subscription for the same user fires no transition; the last one fires offline", async () => {
    const deps = makeDeps();
    deps.contacts.set("bob", ["alice"]);
    deps.contacts.set("alice", ["bob"]);
    const hub = makeHub(deps);
    const aliceSink = sink();
    hub.register("alice", aliceSink.push);

    const unregister1 = hub.register("bob", sink().push);
    const unregister2 = hub.register("bob", sink().push); // second tab
    await settle();
    expect(aliceSink.events).toHaveLength(1); // exactly one online transition
    expect(hub.isOnline("bob")).toBe(true);

    unregister1();
    await settle();
    expect(hub.isOnline("bob")).toBe(true); // still online via tab 2
    expect(aliceSink.events).toHaveLength(1); // no offline transition yet

    unregister2();
    await settle();
    expect(hub.isOnline("bob")).toBe(false);
    expect(aliceSink.events).toHaveLength(2);
    expect(aliceSink.events[1]).toMatchObject({
      type: "presence",
      kind: "update",
      userId: "bob",
      online: false,
    });
  });

  it("unregister is idempotent and safe after the user is gone", () => {
    const hub = makeHub(makeDeps());
    const unregister = hub.register("alice", sink().push);
    unregister();
    expect(() => unregister()).not.toThrow();
    expect(hub.isOnline("alice")).toBe(false);
  });

  it("presence transitions never reach the affected user themself", async () => {
    const deps = makeDeps();
    // alice's contact list includes bob, but bob is NOT alice's contact
    // for this transition: contactsOf(bob) = [alice]; bob must not get
    // his own transition (the registry filters via contactsOf, which
    // the production query excludes self from — here the fake simply
    // omits bob).
    deps.contacts.set("bob", ["alice"]);
    const hub = makeHub(deps);
    const bobSink = sink();
    const unregister = hub.register("bob", bobSink.push);
    await settle();
    expect(bobSink.events).toHaveLength(0);
    unregister();
  });

  it("the snapshot lists online contacts only (self and offline users excluded)", async () => {
    const deps = makeDeps();
    deps.contacts.set("alice", ["bob", "carol", "dave"]);
    const hub = makeHub(deps);
    hub.register("bob", sink().push); // online
    hub.register("carol", sink().push); // online
    // dave: offline. alice: the subscriber herself — excluded by the
    // production contacts query (self excluded); the fake models that
    // by omitting alice from her own contacts list.

    const snapshot = await hub.presenceSnapshotFor("alice");
    expect(snapshot).toEqual({
      type: "presence",
      kind: "snapshot",
      onlineUserIds: ["bob", "carol"],
    });
  });

  it("swallows dependency failures (the triggering mutation already committed)", async () => {
    const deps = makeDeps();
    deps.failParticipants = true;
    deps.failContacts = true;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const hub = makeHub(deps);
      const unregister = hub.register("alice", sink().push);
      await settle();
      // publishMessage/publishConversation must not throw.
      await expect(
        hub.publishMessage(message(1, 7, "alice")),
      ).resolves.toBeUndefined();
      await expect(
        hub.publishConversation(conversation(7)),
      ).resolves.toBeUndefined();
      // The snapshot's contacts failure surfaces (the subscription
      // generator's caller decides how to report it) — but the
      // register-path transition did not crash the process.
      expect(errorSpy).toHaveBeenCalled();
      unregister();
      await settle();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
