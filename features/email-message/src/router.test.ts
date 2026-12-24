// Offline unit tests for the email-message router surface (step 6.4
// stages S2 + S3). No database: the procedure mounting (createCaller
// shape, chat precedent) and the zod input boundaries (defaults,
// limits, cursor shape, search-required-query; S3: the flag-mutation
// inputs and the bulkAction op/mailbox coupling). The DB-backed
// behavior proofs (keyset pagination, scoping, counts; S3: mutations,
// bulk batch behavior, scope denial) live in the *.integration.test.ts
// files, gated on DATABASE_URL — the repo's DB-skip convention
// (features/email imap.test.ts precedent, plan §7).
import { describe, expect, it } from "vitest";

import { emailMessageRouter } from "./router";
import {
  bulkActionZodSchema,
  emailListCursorZodSchema,
  listEmailMessagesZodSchema,
  searchEmailMessagesZodSchema,
  setSeenZodSchema,
  setStarredZodSchema,
} from "./validator";

// createCaller never runs the procedure bodies — building the caller
// proves the surface exists without touching a database.
const caller = emailMessageRouter.createCaller({
  session: { user: { id: "s2-offline-test", role: "employee" } },
});

describe("emailMessageRouter surface", () => {
  it("still mounts the ported legacy procedures", () => {
    expect(typeof caller.getById).toBe("function");
    expect(typeof caller.getManyByIds).toBe("function");
    expect(typeof caller.create).toBe("function");
    expect(typeof caller.deleteById).toBe("function");
    expect(typeof caller.update).toBe("function");
    expect(typeof caller.oldSearch).toBe("function");
    expect(typeof caller.simpleSearch).toBe("function");
  });

  it("mounts the step 6.4 S2 inbox read API", () => {
    expect(typeof caller.list).toBe("function");
    expect(typeof caller.getMessage).toBe("function");
    expect(typeof caller.folderCounts).toBe("function");
    expect(typeof caller.search).toBe("function");
  });

  it("mounts the step 6.4 S3 flag mutations + bulk action", () => {
    expect(typeof caller.setSeen).toBe("function");
    expect(typeof caller.setStarred).toBe("function");
    expect(typeof caller.bulkAction).toBe("function");
  });
});

describe("listEmailMessagesZodSchema", () => {
  it("defaults the mailbox to INBOX and the limit to 50", () => {
    const parsed = listEmailMessagesZodSchema.parse({});
    expect(parsed.mailbox).toBe("INBOX");
    expect(parsed.limit).toBe(50);
    expect(parsed.cursor).toBeUndefined();
  });

  it("bounds the limit to 1-100", () => {
    expect(listEmailMessagesZodSchema.parse({ limit: 1 }).limit).toBe(1);
    expect(listEmailMessagesZodSchema.parse({ limit: 100 }).limit).toBe(100);
    expect(() => listEmailMessagesZodSchema.parse({ limit: 0 })).toThrow();
    expect(() =>
      listEmailMessagesZodSchema.parse({ limit: 101 }),
    ).toThrow();
    expect(() =>
      listEmailMessagesZodSchema.parse({ limit: 1.5 }),
    ).toThrow();
  });

  it("accepts the keyset cursor shape ({date, id}, date nullable)", () => {
    const date = new Date("2026-12-20T09:00:00.000Z");
    const parsed = listEmailMessagesZodSchema.parse({
      cursor: { date, id: 42 },
    });
    expect(parsed.cursor).toEqual({ date, id: 42 });
    const nullDate = listEmailMessagesZodSchema.parse({
      cursor: { date: null, id: 7 },
    });
    expect(nullDate.cursor?.date).toBeNull();
    expect(() =>
      listEmailMessagesZodSchema.parse({ cursor: { id: 1 } }),
    ).toThrow();
    emailListCursorZodSchema.parse({ date: null, id: 1 });
  });

  it("rejects an empty query but accepts a bounded one", () => {
    expect(() => listEmailMessagesZodSchema.parse({ query: "" })).toThrow();
    expect(listEmailMessagesZodSchema.parse({ query: "order" }).query).toBe(
      "order",
    );
    expect(() =>
      listEmailMessagesZodSchema.parse({ query: "x".repeat(201) }),
    ).toThrow();
  });
});

describe("searchEmailMessagesZodSchema", () => {
  it("requires the query (unlike list, where it is optional)", () => {
    expect(() => searchEmailMessagesZodSchema.parse({})).toThrow();
    expect(searchEmailMessagesZodSchema.parse({ query: "order" }).query).toBe(
      "order",
    );
  });

  it("leaves the mailbox UNset by default — unset means all folders", () => {
    const parsed = searchEmailMessagesZodSchema.parse({ query: "order" });
    expect(parsed.mailbox).toBeUndefined();
    expect(parsed.limit).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// Step 6.4 S3 — flag mutation + bulk action input boundaries.
// ---------------------------------------------------------------------------

describe("setSeenZodSchema / setStarredZodSchema", () => {
  it("require an integer id and an explicit boolean", () => {
    expect(setSeenZodSchema.parse({ id: 7, seen: true })).toEqual({
      id: 7,
      seen: true,
    });
    expect(setStarredZodSchema.parse({ id: 7, starred: false })).toEqual({
      id: 7,
      starred: false,
    });
    expect(() => setSeenZodSchema.parse({ id: 7 })).toThrow();
    expect(() => setSeenZodSchema.parse({ seen: true })).toThrow();
    expect(() => setSeenZodSchema.parse({ id: 1.5, seen: true })).toThrow();
    expect(() => setStarredZodSchema.parse({ id: "7", starred: true })).toThrow();
  });
});

describe("bulkActionZodSchema", () => {
  it("accepts every plan op (§9 row S3: seen/unseen/star/unstar/trash/move)", () => {
    for (const op of ["seen", "unseen", "star", "unstar", "trash"]) {
      expect(bulkActionZodSchema.parse({ op, ids: [1] }).op).toBe(op);
    }
    expect(
      bulkActionZodSchema.parse({ op: "move", ids: [1], mailbox: "Archive" }),
    ).toMatchObject({ op: "move", mailbox: "Archive" });
  });

  it("rejects an unknown op", () => {
    expect(() => bulkActionZodSchema.parse({ op: "delete", ids: [1] })).toThrow();
  });

  it("bounds ids to 1..500 integers", () => {
    expect(bulkActionZodSchema.parse({ op: "seen", ids: [1, 2, 3] }).ids).toEqual([1, 2, 3]);
    expect(() => bulkActionZodSchema.parse({ op: "seen", ids: [] })).toThrow();
    expect(() =>
      bulkActionZodSchema.parse({
        op: "seen",
        ids: Array.from({ length: 501 }, (_, i) => i + 1),
      }),
    ).toThrow();
    expect(() => bulkActionZodSchema.parse({ op: "seen", ids: [1.5] })).toThrow();
  });

  it("requires mailbox exactly for op=move", () => {
    // A move without a destination is rejected...
    expect(() => bulkActionZodSchema.parse({ op: "move", ids: [1] })).toThrow();
    // ...and a stray mailbox on any other op is rejected too (the
    // discriminated union has no mailbox variant there).
    expect(() =>
      bulkActionZodSchema.parse({ op: "trash", ids: [1], mailbox: "Trash" }),
    ).toThrow();
    expect(() =>
      bulkActionZodSchema.parse({ op: "seen", ids: [1], mailbox: "INBOX" }),
    ).toThrow();
  });
});