// Offline unit tests for the chat router's logic (step 4 stage A).
// No database: the pure helpers (dmKey, page assembly, ordering), the
// unique-violation detection, the membership check against a fake db,
// and the zod boundary validators (design §5.4). The CRUD /
// authorization / persistence proofs against a REAL Postgres live in
// router.integration.test.ts (gated on CHAT_TEST_DATABASE_URL).
import { describe, expect, it } from "vitest";
import type { DB } from "@bluevoid/db";

import {
  assembleMessagePage,
  assertMembership,
  dmKeyFor,
  isUniqueViolation,
  sortByRecentActivity,
} from "./router";
import {
  createDmZodSchema,
  createGroupZodSchema,
  listMessagesZodSchema,
  sendMessageZodSchema,
  subscribeEventsZodSchema,
} from "./validator";

describe("dmKeyFor", () => {
  it("is order-independent (both directions map to min:max)", () => {
    expect(dmKeyFor("alice", "bob")).toBe("alice:bob");
    expect(dmKeyFor("bob", "alice")).toBe("alice:bob");
  });

  it("keeps distinct pairs distinct", () => {
    expect(dmKeyFor("alice", "bob")).not.toBe(dmKeyFor("alice", "carol"));
  });

  it("handles varchar(255)-length ids within the column's width budget", () => {
    const a = "a".repeat(255);
    const b = "b".repeat(255);
    const key = dmKeyFor(a, b);
    expect(key).toBe(`${a}:${b}`);
    expect(key.length).toBe(511); // ≤ the varchar(515) column
  });
});

describe("isUniqueViolation", () => {
  it("detects the postgres unique-violation SQLSTATE", () => {
    expect(isUniqueViolation({ code: "23505" })).toBe(true);
  });

  it("detects the duplicate-key message when no code is present", () => {
    expect(
      isUniqueViolation(
        new Error(
          'duplicate key value violates unique constraint "chat_conversations_dm_key_idx"',
        ),
      ),
    ).toBe(true);
  });

  it("passes through unrelated errors", () => {
    expect(isUniqueViolation({ code: "23503" })).toBe(false);
    expect(isUniqueViolation(new Error("connection reset"))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation("23505")).toBe(false);
  });

  it("walks the drizzle-wrapped cause chain (DrizzleQueryError)", () => {
    // drizzle's wrapper message is "Failed query: ..." — the violation
    // only exists on the wrapped driver error.
    const wrapped = new Error("Failed query: insert into \"chat_conversations\"");
    wrapped.cause = Object.assign(
      new Error('duplicate key value violates unique constraint "chat_conversations_dm_key_idx"'),
      { code: "23505" },
    );
    expect(isUniqueViolation(wrapped)).toBe(true);

    // A wrapped NON-violation must not trigger the retry path.
    const wrappedOther = new Error("Failed query: insert into \"chat_messages\"");
    wrappedOther.cause = Object.assign(new Error("invalid input value"), {
      code: "22P02",
    });
    expect(isUniqueViolation(wrappedOther)).toBe(false);
  });
});

describe("assembleMessagePage", () => {
  const row = (id: number) => ({ id });

  it("returns everything ascending when the page is not full", () => {
    const { messages, hasMore } = assembleMessagePage(
      [row(3), row(2), row(1)],
      50,
    );
    expect(messages.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(hasMore).toBe(false);
  });

  it("trims the limit+1 probe row and reports hasMore", () => {
    // Newest-first probe rows for limit 2 over ids 5..1: the third row
    // (id 3) only answers hasMore and must not leak into the page.
    const { messages, hasMore } = assembleMessagePage(
      [row(5), row(4), row(3)],
      2,
    );
    expect(messages.map((m) => m.id)).toEqual([4, 5]);
    expect(hasMore).toBe(true);
  });

  it("returns an empty ascending page for no rows", () => {
    const { messages, hasMore } = assembleMessagePage([], 50);
    expect(messages).toEqual([]);
    expect(hasMore).toBe(false);
  });

  it("does not mutate the input array", () => {
    const rows = [row(2), row(1)];
    assembleMessagePage(rows, 50);
    expect(rows.map((m) => m.id)).toEqual([2, 1]);
  });
});

describe("sortByRecentActivity", () => {
  const minutesAgo = (minutes: number) =>
    new Date(Date.now() - minutes * 60_000);

  it("orders by the last message, falling back to the conversation createdAt", () => {
    const sorted = sortByRecentActivity([
      { id: 1, createdAt: minutesAgo(60), lastMessage: { createdAt: minutesAgo(50) } },
      { id: 2, createdAt: minutesAgo(30), lastMessage: null },
      { id: 3, createdAt: minutesAgo(10), lastMessage: { createdAt: minutesAgo(5) } },
    ]);
    // Activity keys: 5m < 30m < 50m ago → newest first: 3, 2, 1.
    expect(sorted.map((c) => c.id)).toEqual([3, 2, 1]);
  });

  it("breaks activity ties by conversation id descending", () => {
    const same = minutesAgo(10);
    const sorted = sortByRecentActivity([
      { id: 1, createdAt: same, lastMessage: null },
      { id: 2, createdAt: same, lastMessage: null },
    ]);
    expect(sorted.map((c) => c.id)).toEqual([2, 1]);
  });

  it("does not mutate the input array", () => {
    const items = [
      { id: 1, createdAt: minutesAgo(10), lastMessage: null },
      { id: 2, createdAt: minutesAgo(1), lastMessage: null },
    ];
    sortByRecentActivity(items);
    expect(items.map((c) => c.id)).toEqual([1, 2]);
  });
});

describe("assertMembership", () => {
  const fakeDb = (participation: object | null) =>
    ({
      query: {
        chatConversationParticipants: {
          findFirst: async () => participation,
        },
      },
    }) as unknown as DB;

  it("passes when a participant row exists", async () => {
    await expect(
      assertMembership(fakeDb({ id: 1 }), 7, "alice"),
    ).resolves.toBeUndefined();
  });

  it("denies with FORBIDDEN when the caller is not a participant", async () => {
    await expect(
      assertMembership(fakeDb(null), 7, "mallory"),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("input validators (design §5.4)", () => {
  it("createDm accepts a user id and rejects empty/oversized ones", () => {
    expect(createDmZodSchema.parse({ userId: "abc" })).toEqual({
      userId: "abc",
    });
    expect(() => createDmZodSchema.parse({ userId: "" })).toThrow();
    expect(() =>
      createDmZodSchema.parse({ userId: "x".repeat(256) }),
    ).toThrow();
  });

  it("createGroup trims the title and bounds it to 1–100", () => {
    expect(
      createGroupZodSchema.parse({ title: "  Team  ", userIds: ["b"] }),
    ).toEqual({ title: "Team", userIds: ["b"] });
    expect(() =>
      createGroupZodSchema.parse({ title: "   ", userIds: ["b"] }),
    ).toThrow();
    expect(() =>
      createGroupZodSchema.parse({ title: "x".repeat(101), userIds: ["b"] }),
    ).toThrow();
  });

  it("createGroup bounds userIds to 1–50", () => {
    expect(() =>
      createGroupZodSchema.parse({ title: "t", userIds: [] }),
    ).toThrow();
    expect(() =>
      createGroupZodSchema.parse({
        title: "t",
        userIds: Array.from({ length: 51 }, (_, i) => `u${i}`),
      }),
    ).toThrow();
  });

  it("messages.list defaults limit to 50 and bounds it to 1–100", () => {
    expect(listMessagesZodSchema.parse({ conversationId: 1 })).toEqual({
      conversationId: 1,
      limit: 50,
    });
    expect(
      listMessagesZodSchema.parse({ conversationId: 1, limit: 100 }).limit,
    ).toBe(100);
    expect(() =>
      listMessagesZodSchema.parse({ conversationId: 1, limit: 0 }),
    ).toThrow();
    expect(() =>
      listMessagesZodSchema.parse({ conversationId: 1, limit: 101 }),
    ).toThrow();
    expect(() => listMessagesZodSchema.parse({ conversationId: 0 })).toThrow();
    expect(() =>
      listMessagesZodSchema.parse({ conversationId: 1, beforeId: -1 }),
    ).toThrow();
  });

  it("messages.send trims the body and bounds it to 1–4000", () => {
    expect(
      sendMessageZodSchema.parse({ conversationId: 1, body: "  hi  " }),
    ).toEqual({ conversationId: 1, body: "hi" });
    expect(() =>
      sendMessageZodSchema.parse({ conversationId: 1, body: "   " }),
    ).toThrow();
    expect(() =>
      sendMessageZodSchema.parse({ conversationId: 1, body: "x".repeat(4001) }),
    ).toThrow();
    expect(
      sendMessageZodSchema.parse({ conversationId: 1, body: "x".repeat(4000) })
        .body,
    ).toHaveLength(4000);
  });

  it("events.subscribe prefaults to {} (initial connect sends no input) and accepts an optional lastEventId", () => {
    // The initial SSE connect sends no input at all; the HTTP layer may
    // inject `lastEventId` from the Last-Event-ID header on a resume.
    expect(subscribeEventsZodSchema.parse(undefined)).toEqual({});
    expect(subscribeEventsZodSchema.parse({})).toEqual({});
    expect(subscribeEventsZodSchema.parse({ lastEventId: "42" })).toEqual({
      lastEventId: "42",
    });
    // A non-string lastEventId is rejected at the boundary.
    expect(() => subscribeEventsZodSchema.parse({ lastEventId: 42 })).toThrow();
  });
});