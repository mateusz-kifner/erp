// registry.oracle.property.test.ts — the fan-out registry's delivery law as a
// PROPERTY over generated (register / unregister / publish / snapshot) action
// sequences (step 4 stage B / PC35; design: docs/step4-ws-design.md §5.3
// firehose / §4 same-process topology / decision log #6 presence, and the
// module's own recorded decisions in src/registry.ts). The fixture tests
// (registry.test.ts) pin the documented corners; this oracle states the same
// law over generated action histories in the SETTLED regime and checks the
// pair against an independent model (ORC-002: the model imports no production
// code — the delivery semantics are written from the recorded decisions, which
// state the law uniquely, and the calibrations prove the check is falsifiable).
//
// The LAW: presence transitions go to the affected user's contacts only (self
// excluded); fan-out reaches every live participant subscriber incl. the
// sender; with zero live subscribers no DB read runs; a failing dependency is
// logged, never thrown (except the snapshot, whose failure surfaces). Every
// bound below carries an inline authority.

import fc from "fast-check";

import {
  differs,
  oracleProperty,
  pass,
  type FixedHistory,
} from "@tanstack/oracles";

import { createChatEventHub, type ChatEvent } from "./registry";
import type { ChatConversationRow, ChatMessageRow } from "./registry";

// ---------------------------------------------------------------------------
// The plan — the fake DB plus an action sequence.
// ---------------------------------------------------------------------------

const USERS = ["alice", "bob", "carol", "dave"] as const;
const CONVERSATIONS = [1, 2, 3] as const;

type UserName = (typeof USERS)[number];

// Conversation membership as a record of per-user booleans: an fc.record over
// primitive leaves, which the take-back contract endorses (and it is
// duplicate-free by construction, unlike fc.array over constantFrom).
type Membership = Record<UserName, boolean>;

// Concise constructor for the fixed histories: mem("alice","bob") is the
// membership of a conversation whose participants are alice and bob.
const mem = (...users: UserName[]): Membership => ({
  alice: users.includes("alice"),
  bob: users.includes("bob"),
  carol: users.includes("carol"),
  dave: users.includes("dave"),
});

type Action =
  | { kind: "register"; userId: string }
  | { kind: "unregister"; sink: number }
  | { kind: "publishMessage"; conversationId: number; messageId: number }
  | { kind: "publishConversation"; conversationId: number }
  | { kind: "snapshot"; userId: string };

type RegistryHistory = {
  // Membership per conversation, in CONVERSATIONS order (conv 1, 2, 3).
  participants: [Membership, Membership, Membership];
  failParticipants: boolean;
  failContacts: boolean;
  actions: ReadonlyArray<Action>;
};

// A normalized event: the observable identity of what a sink receives (the
// wire payload is transport-agnostic per registry.ts:13-15, so we compare the
// domain fields that decide delivery).
type NormEvent =
  | { type: "presence"; userId: string; online: boolean }
  | { type: "message"; conversationId: number; messageId: number }
  | { type: "conversation"; conversationId: number };

type SnapshotObservation =
  | { userId: string; onlineUserIds: string[] }
  | { userId: string; threw: true };

type HubState = {
  sinkEvents: NormEvent[][];
  isOnline: boolean[];
  snapshots: SnapshotObservation[];
  participantsCalls: number;
  publishResults: Array<"resolved" | "threw">;
};

const membershipToUsers = (m: Membership): UserName[] =>
  USERS.filter((u) => m[u]);

const buildParticipants = (plan: RegistryHistory): Map<number, UserName[]> =>
  new Map(
    CONVERSATIONS.map(
      // The plan type pins one membership per conversation (tuple length 3 =
      // CONVERSATIONS length 3), so the index is in range by construction.
      (conversationId, i) =>
        [
          conversationId,
          membershipToUsers(plan.participants[i] as Membership),
        ] as const,
    ),
  );

// ---------------------------------------------------------------------------
// The model — an independent restatement of the documented registry.
// ORC-002: no production import. Each step cites the authority that states it.
// ---------------------------------------------------------------------------

/**
 * Contacts of `userId` per the §5.3 privacy filter: every user sharing ≥ 1
 * conversation with them, SELF EXCLUDED, deduped. The production query
 * (registry.ts:263-283) enforces this with a self-join + `ne(self)`; the model
 * mirrors it so the oracle tests the end-to-end privacy rule. Sorted for a
 * deterministic observation order (the snapshot list's order is not a
 * documented law — only its membership is).
 */
function computeContacts(
  participants: Map<number, UserName[]>,
  userId: string,
): string[] {
  const result = new Set<string>();
  for (const list of participants.values()) {
    if (list.includes(userId as UserName)) {
      for (const other of list) {
        if (other !== userId) result.add(other);
      }
    }
  }
  return [...result].sort();
}

type ModelSink = { userId: string; events: NormEvent[]; active: boolean };

function simulate(plan: RegistryHistory): HubState {
  const participants = buildParticipants(plan);
  const contactsOf = (userId: string): string[] | "throw" =>
    plan.failContacts ? "throw" : computeContacts(participants, userId);

  const sinks: ModelSink[] = [];
  const userActive = new Map<string, number>();
  const bump = (userId: string, delta: number): number => {
    const next = (userActive.get(userId) ?? 0) + delta;
    userActive.set(userId, next);
    return next;
  };
  // The active sinks of a user, in registration order. Returning the sinks
  // (not indices) keeps the delivery loops free of unchecked indexed reads.
  const activeSinksOf = (userId: string): ModelSink[] =>
    sinks.filter((s) => s.userId === userId && s.active);
  const totalActive = (): number => sinks.filter((s) => s.active).length;

  // Best-effort presence delivery (registry.ts:141-150): a failing contacts
  // lookup is logged, never thrown, and delivers nothing.
  const deliverPresence = (userId: string, online: boolean): void => {
    const contacts = contactsOf(userId);
    if (contacts === "throw") return; // logged, swallowed (registry.ts:147-149)
    const event: NormEvent = { type: "presence", userId, online };
    for (const contactId of contacts)
      for (const sink of activeSinksOf(contactId)) sink.events.push(event);
  };

  let participantsCalls = 0;
  const snapshots: SnapshotObservation[] = [];
  const publishResults: Array<"resolved" | "threw"> = [];

  // Best-effort conversation fan-out (registry.ts:193-209): fast path with
  // zero subscribers (no DB read), fresh participant lookup, delivery to every
  // live participant subscriber (incl. sender); a failing lookup is logged,
  // never thrown.
  const publishToConversation = (
    conversationId: number,
    makeEvent: () => NormEvent,
  ): void => {
    if (totalActive() === 0) return; // fast path: subscribers.size === 0
    participantsCalls += 1;
    if (plan.failParticipants) return; // logged, swallowed — publish resolves
    const list = participants.get(conversationId) ?? [];
    const event = makeEvent();
    for (const userId of list)
      for (const sink of activeSinksOf(userId)) sink.events.push(event);
  };

  for (const action of plan.actions) {
    if (action.kind === "register") {
      sinks.push({ userId: action.userId, events: [], active: true });
      const isFirst = bump(action.userId, +1) === 1;
      // Online on the FIRST live subscription (registry.ts:100-104, 160-167).
      if (isFirst) deliverPresence(action.userId, true);
      continue;
    }
    if (action.kind === "unregister") {
      const sink = sinks[action.sink];
      // unregister is idempotent and safe after the user is gone
      // (registry.ts:169-172; registry.test.ts:204-210).
      if (sink === undefined || !sink.active) continue;
      sink.active = false;
      const remaining = bump(sink.userId, -1);
      // Offline on the LAST live subscription (registry.ts:103-104, 176-184).
      if (remaining === 0) deliverPresence(sink.userId, false);
      continue;
    }
    if (action.kind === "publishMessage") {
      publishToConversation(action.conversationId, () => ({
        type: "message",
        conversationId: action.conversationId,
        messageId: action.messageId,
      }));
      publishResults.push("resolved"); // best-effort: never throws
      continue;
    }
    if (action.kind === "publishConversation") {
      publishToConversation(action.conversationId, () => ({
        type: "conversation",
        conversationId: action.conversationId,
      }));
      publishResults.push("resolved");
      continue;
    }
    // snapshot: the online subset of contacts. NOT best-effort — a failing
    // contacts lookup surfaces to the caller (registry.test.ts:262-264).
    const contacts = contactsOf(action.userId);
    if (contacts === "throw") {
      snapshots.push({ userId: action.userId, threw: true });
    } else {
      snapshots.push({
        userId: action.userId,
        onlineUserIds: contacts.filter((c) => (userActive.get(c) ?? 0) > 0),
      });
    }
  }

  return {
    sinkEvents: sinks.map((s) => s.events),
    isOnline: USERS.map((u) => (userActive.get(u) ?? 0) > 0),
    snapshots,
    participantsCalls,
    publishResults,
  };
}

// ---------------------------------------------------------------------------
// The grammar — the domain of legal action sequences.
// ---------------------------------------------------------------------------

const usersArb = fc.constantFrom(...USERS);
const conversationArb = fc.constantFrom(...CONVERSATIONS);

const actionArb: fc.Arbitrary<Action> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("register" as const),
      userId: usersArb,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("unregister" as const),
      sink: fc.integer({ min: 0, max: 14 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("publishMessage" as const),
      conversationId: conversationArb,
      messageId: fc.integer({ min: 1, max: 500 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("publishConversation" as const),
      conversationId: conversationArb,
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("snapshot" as const),
      userId: usersArb,
    }),
  },
);

const membershipArb: fc.Arbitrary<Membership> = fc.record({
  alice: fc.boolean(),
  bob: fc.boolean(),
  carol: fc.boolean(),
  dave: fc.boolean(),
});

const registryHistory: fc.Arbitrary<RegistryHistory> = fc.record({
  // fc.tuple over three membership records — take-backable (no .map).
  participants: fc.tuple(membershipArb, membershipArb, membershipArb),
  failParticipants: fc.boolean(),
  failContacts: fc.boolean(),
  actions: fc.array(actionArb, { minLength: 1, maxLength: 18 }),
});

// ---------------------------------------------------------------------------
// Fixed histories — the documented corners the generated space may miss.
// Each mirrors a registry.test.ts fixture (the pinned-corner authority).
// ---------------------------------------------------------------------------

const fixed: ReadonlyArray<FixedHistory<RegistryHistory>> = [
  {
    name: "delivers a published message to the participants' sinks",
    history: {
      participants: [mem("alice", "bob"), mem(), mem()],
      failParticipants: false,
      failContacts: false,
      actions: [
        { kind: "register", userId: "alice" },
        { kind: "register", userId: "bob" },
        { kind: "publishMessage", conversationId: 1, messageId: 1 },
      ],
    },
  },
  {
    name: "includes the sender in the fan-out (clients dedupe by id)",
    history: {
      participants: [mem("alice", "bob"), mem(), mem()],
      failParticipants: false,
      failContacts: false,
      actions: [
        { kind: "register", userId: "alice" },
        { kind: "publishMessage", conversationId: 1, messageId: 1 },
      ],
    },
  },
  {
    name: "does not deliver to users outside the conversation",
    history: {
      participants: [mem("alice", "bob"), mem(), mem()],
      failParticipants: false,
      failContacts: false,
      actions: [
        { kind: "register", userId: "alice" },
        { kind: "register", userId: "carol" }, // NOT a participant of conv 1
        { kind: "publishMessage", conversationId: 1, messageId: 1 },
      ],
    },
  },
  {
    name: "fast path: with zero subscribers, no participant query runs",
    history: {
      participants: [mem("alice", "bob"), mem(), mem()],
      failParticipants: false,
      failContacts: false,
      actions: [
        { kind: "publishMessage", conversationId: 1, messageId: 1 },
        { kind: "publishConversation", conversationId: 1 },
      ],
    },
  },
  {
    name: "first subscription fires an online transition to contacts only",
    history: {
      // alice & bob share conv 1, so each is the other's contact; carol shares
      // nothing with bob, so carol must NOT see bob's online transition.
      participants: [mem("alice", "bob"), mem(), mem()],
      failParticipants: false,
      failContacts: false,
      actions: [
        { kind: "register", userId: "alice" },
        { kind: "register", userId: "carol" },
        { kind: "register", userId: "bob" },
      ],
    },
  },
  {
    name: "a second subscription fires no transition; the last fires offline",
    history: {
      participants: [mem("alice", "bob"), mem(), mem()],
      failParticipants: false,
      failContacts: false,
      actions: [
        { kind: "register", userId: "alice" }, // sink 0
        { kind: "register", userId: "bob" }, // sink 1 (first → online)
        { kind: "register", userId: "bob" }, // sink 2 (second → no transition)
        { kind: "unregister", sink: 1 }, // still online via sink 2
        { kind: "unregister", sink: 2 }, // last → offline
      ],
    },
  },
  {
    name: "presence transitions never reach the affected user themself",
    history: {
      // bob shares conv 1 only with alice; bob's own transition must not reach
      // bob (contactsOf excludes self).
      participants: [mem("alice", "bob"), mem(), mem()],
      failParticipants: false,
      failContacts: false,
      actions: [{ kind: "register", userId: "bob" }], // sink 0
    },
  },
  {
    name: "the snapshot lists online contacts only (self and offline excluded)",
    history: {
      participants: [mem("alice", "bob", "carol", "dave"), mem(), mem()],
      failParticipants: false,
      failContacts: false,
      actions: [
        { kind: "register", userId: "bob" }, // online
        { kind: "register", userId: "carol" }, // online
        // dave offline; alice the subscriber herself (excluded by contactsOf).
        { kind: "snapshot", userId: "alice" },
      ],
    },
  },
  {
    name: "swallows a failing participant lookup (publish resolves, no delivery)",
    history: {
      participants: [mem("alice", "bob"), mem(), mem()],
      failParticipants: true,
      failContacts: false,
      actions: [
        { kind: "register", userId: "alice" },
        { kind: "publishMessage", conversationId: 1, messageId: 1 },
      ],
    },
  },
];

// ---------------------------------------------------------------------------
// The oracle — law, model, driver, check, calibrations.
// ---------------------------------------------------------------------------

const REGISTRY_LAW =
  "every delivered event, snapshot, and DB-call count equals the independent model";

function normalize(event: ChatEvent): NormEvent {
  if (event.type === "presence" && event.kind === "update") {
    return { type: "presence", userId: event.userId, online: event.online };
  }
  if (event.type === "message") {
    return {
      type: "message",
      conversationId: event.conversationId,
      messageId: event.message.id,
    };
  }
  if (event.type === "conversation") {
    return { type: "conversation", conversationId: event.conversation.id };
  }
  // ChatPresenceSnapshotEvent never reaches a sink: the hub pushes only live
  // transitions and fan-outs; the router applies snapshots at the subscription
  // boundary (registry.ts:62-66 — the oracle's `limits` record this). A
  // snapshot here would mean the delivery surface changed — fail loudly
  // rather than normalize an event the model does not predict.
  throw new Error(
    "presence snapshot reached a sink — snapshots belong to the router",
  );
}

const makeMessage = (
  conversationId: number,
  messageId: number,
): ChatMessageRow =>
  ({
    id: messageId,
    conversationId,
    senderId: "alice",
    body: `m${messageId}`,
  }) as ChatMessageRow;

const makeConversation = (conversationId: number): ChatConversationRow =>
  ({
    id: conversationId,
    kind: "dm",
    title: null,
    dmKey: null,
  }) as ChatConversationRow;

// One macrotask turn flushes the fire-and-forget presence-delivery chain
// deterministically (the fake deps resolve immediately, so the whole chain is
// pure microtasks — registry.test.ts:68-73).
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

oracleProperty({
  id: "chat-fanout-registry-delivery",
  law: {
    statement:
      "For every fake-DB setup and every sequence of register/unregister/" +
      "publishMessage/publishConversation/snapshot actions, observed in the " +
      "settled regime: a user is online while ≥ 1 live registration exists; " +
      "the FIRST registration fires an online presence transition and the LAST " +
      "unregistration an offline one, each delivered to the affected user's " +
      "contacts only (users sharing ≥ 1 conversation with them, self excluded) " +
      "— never to the affected user themself; a second concurrent registration " +
      "fires no transition; publishMessage/publishConversation fan out to every " +
      "live participant subscriber INCLUDING the sender and to no one outside " +
      "the conversation; with zero live subscribers a publish runs no DB query; " +
      "a failing participant/contacts lookup is logged and swallowed (publish " +
      "resolves, a presence transition delivers nothing) EXCEPT the snapshot, " +
      "whose contacts failure surfaces; unregister is idempotent. Every " +
      "delivered event, snapshot, and DB-call count equals the independent " +
      "model's prediction.",
    authority:
      "src/registry.ts recorded decisions (header lines 16-33: participant " +
      "lookups at publish time with a zero-subscriber fast path; presence to " +
      "contacts only, self excluded, §5.3 privacy filter; best-effort delivery " +
      "logged never thrown; the known v1 out-of-order interleave limitation) + " +
      "the corners pinned by src/registry.test.ts (deliver-to-participants, " +
      "sender included, non-participant excluded, fast path, conversation " +
      "fan-out, online-to-contacts-only, second-subscription-no-transition + " +
      "last-offline, idempotent unregister, self never receives own " +
      "transition, snapshot online-only, dependency failures swallowed) + " +
      "docs/step4-ws-design.md §5.3/§4/decision log #6.",
    limits:
      "Not established: the SETTLED regime only — two rapid subscribe/" +
      "unsubscribe cycles for one user can interleave their async transition " +
      "deliveries out of order (registry.ts:30-33, a recorded v1 limitation " +
      "that self-heals on the next snapshot), so generated histories settle " +
      "between actions and never probe the race; the production singleton's " +
      "actual SQL (getDb reads) is covered by the gated integration suite, " +
      "this oracle tests the injected-deps hub logic; the `tracked()` SSE " +
      "envelope is applied at the subscription boundary (router.ts), not here " +
      "(registry stays transport-agnostic, registry.ts:13-15); cross-process " +
      "fan-out (design §3 records this registry as the same-process answer).",
  },
  histories: {
    arbitrary: registryHistory,
    runs: 40,
    fixedSeeds: [1],
    fixed,
  },
  model: (plan): { state: HubState } => ({ state: simulate(plan) }),
  driver: async (plan, observe) => {
    const participants = buildParticipants(plan);
    let participantsCalls = 0;
    const hub = createChatEventHub({
      participantsOfConversation: async (conversationId) => {
        participantsCalls += 1;
        if (plan.failParticipants) throw new Error("db down");
        return participants.get(conversationId) ?? [];
      },
      contactsOf: async (userId) => {
        if (plan.failContacts) throw new Error("db down");
        return computeContacts(participants, userId);
      },
    });

    const sinks: Array<{ events: NormEvent[] }> = [];
    const unregisterFns: Array<() => void> = [];
    const snapshots: SnapshotObservation[] = [];
    const publishResults: Array<"resolved" | "threw"> = [];

    for (const action of plan.actions) {
      if (action.kind === "register") {
        const events: NormEvent[] = [];
        sinks.push({ events });
        unregisterFns.push(
          hub.register(action.userId, (event) => {
            events.push(normalize(event));
          }),
        );
      } else if (action.kind === "unregister") {
        // Idempotent + safe after the user is gone; an index that was never
        // registered (or already unregistered) is a no-op.
        unregisterFns[action.sink]?.();
      } else if (action.kind === "publishMessage") {
        try {
          await hub.publishMessage(
            makeMessage(action.conversationId, action.messageId),
          );
          publishResults.push("resolved");
        } catch {
          publishResults.push("threw");
        }
      } else if (action.kind === "publishConversation") {
        try {
          await hub.publishConversation(makeConversation(action.conversationId));
          publishResults.push("resolved");
        } catch {
          publishResults.push("threw");
        }
      } else {
        try {
          const snap = await hub.presenceSnapshotFor(action.userId);
          snapshots.push({
            userId: action.userId,
            onlineUserIds: snap.onlineUserIds,
          });
        } catch {
          snapshots.push({ userId: action.userId, threw: true });
        }
      }
      await settle();
    }

    observe("sinkEvents", sinks.map((s) => s.events));
    observe("isOnline", USERS.map((u) => hub.isOnline(u)));
    observe("snapshots", snapshots);
    observe("participantsCalls", participantsCalls);
    observe("publishResults", publishResults);
  },
  check: (_plan, observations, expected) => {
    const get = (name: string): unknown =>
      observations.find((observation) => observation.checkpoint === name)
        ?.value;
    return (
      differs(
        "sinkEvents",
        REGISTRY_LAW,
        get("sinkEvents"),
        expected.state.sinkEvents,
      ) ??
      differs(
        "isOnline",
        REGISTRY_LAW,
        get("isOnline"),
        expected.state.isOnline,
      ) ??
      differs(
        "snapshots",
        REGISTRY_LAW,
        get("snapshots"),
        expected.state.snapshots,
      ) ??
      differs(
        "participantsCalls",
        REGISTRY_LAW,
        get("participantsCalls"),
        expected.state.participantsCalls,
      ) ??
      differs(
        "publishResults",
        REGISTRY_LAW,
        get("publishResults"),
        expected.state.publishResults,
      ) ??
      pass
    );
  },
  calibrations: [
    {
      name: "fan-out excludes the sender (registry.test.ts:94-107 violated)",
      law: REGISTRY_LAW,
      history: {
        fixed: "includes the sender in the fan-out (clients dedupe by id)",
      },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "sinkEvents") return observation;
          // Drop the sender's own message event (sink 0 = alice, the sender).
          const sinkEvents = (observation.value as NormEvent[][]).map(
            (events, i) =>
              i === 0 ? events.filter((e) => e.type !== "message") : events,
          );
          return { ...observation, value: sinkEvents };
        }),
    },
    {
      name: "fast path reads the DB anyway (registry.ts:197 violated)",
      law: REGISTRY_LAW,
      history: {
        fixed: "fast path: with zero subscribers, no participant query runs",
      },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "participantsCalls"
            ? { ...observation, value: (observation.value as number) + 2 }
            : observation,
        ),
    },
    {
      name: "online transition reaches everyone, not just contacts (§5.3 violated)",
      law: REGISTRY_LAW,
      history: {
        fixed:
          "first subscription fires an online transition to contacts only",
      },
      corrupt: (trace) =>
        trace.map((observation) => {
          if (observation.checkpoint !== "sinkEvents") return observation;
          // carol (sink 1) shares no conversation with bob, yet now receives
          // his online transition — the privacy filter removed.
          const sinkEvents = (observation.value as NormEvent[][]).map(
            (events, i) =>
              i === 1
                ? [
                    ...events,
                    {
                      type: "presence" as const,
                      userId: "bob",
                      online: true,
                    },
                  ]
                : events,
          );
          return { ...observation, value: sinkEvents };
        }),
    },
    {
      name: "a failing participant lookup throws instead of being swallowed (registry.ts:26-29 violated)",
      law: REGISTRY_LAW,
      history: {
        fixed:
          "swallows a failing participant lookup (publish resolves, no delivery)",
      },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "publishResults"
            ? { ...observation, value: ["threw"] }
            : observation,
        ),
    },
  ],
  owns: ["src/registry.ts"],
});
