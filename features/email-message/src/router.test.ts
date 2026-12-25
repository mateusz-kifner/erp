// Offline unit tests for the email-message router surface (step 6.4
// stages S2 + S3 + S4). No database: the procedure mounting (createCaller
// shape, chat precedent) and the zod input boundaries (defaults,
// limits, cursor shape, search-required-query; S3: the flag-mutation
// inputs and the bulkAction op/mailbox coupling; S4: the folder
// lifecycle inputs). The DB-backed behavior proofs (keyset pagination,
// scoping, counts; S3: mutations, bulk batch behavior, scope denial;
// S4: lifecycle CRUD, FK-order purge) live in the *.integration.test.ts
// files, gated on DATABASE_URL — the repo's DB-skip convention
// (features/email imap.test.ts precedent, plan §7).
import { describe, expect, it } from "vitest";

import { emailMessageRouter } from "./router";
import {
  bulkActionZodSchema,
  emailListCursorZodSchema,
  listEmailMessagesZodSchema,
  listThreadsZodSchema,
  moveMessageZodSchema,
  permanentDeleteZodSchema,
  restoreZodSchema,
  searchEmailMessagesZodSchema,
  setSeenZodSchema,
  setStarredZodSchema,
  threadZodSchema,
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

  it("mounts the step 6.4 S4 folder lifecycle", () => {
    expect(typeof caller.moveMessage).toBe("function");
    expect(typeof caller.restore).toBe("function");
    expect(typeof caller.permanentDelete).toBe("function");
  });

  it("mounts the step 6.4 S5 threading read API", () => {
    expect(typeof caller.thread).toBe("function");
    expect(typeof caller.listThreads).toBe("function");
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

// ---------------------------------------------------------------------------
// Step 6.4 S4 — folder lifecycle input boundaries.
// ---------------------------------------------------------------------------

describe("moveMessageZodSchema / restoreZodSchema / permanentDeleteZodSchema", () => {
  it("moveMessage requires an integer id and a bounded mailbox", () => {
    expect(moveMessageZodSchema.parse({ id: 7, mailbox: "Archive" })).toEqual({
      id: 7,
      mailbox: "Archive",
    });
    // Any IMAP path is accepted (the system-folder semantics live in the
    // service/delegate, not the boundary).
    expect(
      moveMessageZodSchema.parse({ id: 7, mailbox: "Projects/2026" }).mailbox,
    ).toBe("Projects/2026");
    expect(() => moveMessageZodSchema.parse({ id: 7 })).toThrow();
    expect(() => moveMessageZodSchema.parse({ id: 7, mailbox: "" })).toThrow();
    expect(() =>
      moveMessageZodSchema.parse({ id: 7, mailbox: "x".repeat(256) }),
    ).toThrow();
    expect(() =>
      moveMessageZodSchema.parse({ id: 1.5, mailbox: "Trash" }),
    ).toThrow();
  });

  it("restore requires only an integer id", () => {
    expect(restoreZodSchema.parse({ id: 7 })).toEqual({ id: 7 });
    expect(() => restoreZodSchema.parse({})).toThrow();
    expect(() => restoreZodSchema.parse({ id: "7" })).toThrow();
    expect(() => restoreZodSchema.parse({ id: 1.5 })).toThrow();
  });

  it("permanentDelete reuses the bulk 1..500 ids cap", () => {
    expect(permanentDeleteZodSchema.parse({ ids: [1, 2] }).ids).toEqual([1, 2]);
    expect(() => permanentDeleteZodSchema.parse({ ids: [] })).toThrow();
    expect(() =>
      permanentDeleteZodSchema.parse({
        ids: Array.from({ length: 501 }, (_, i) => i + 1),
      }),
    ).toThrow();
    expect(() => permanentDeleteZodSchema.parse({ ids: [1.5] })).toThrow();
  });
});

// ---------------------------------------------------------------------------
// Step 6.4 S5 — threading input boundaries (plan §7 row S5).
// ---------------------------------------------------------------------------

describe("threadZodSchema", () => {
  it("requires a bounded non-empty thread key", () => {
    expect(threadZodSchema.parse({ key: "<order@fake.local>" })).toEqual({
      key: "<order@fake.local>",
    });
    // The column is varchar(255) — the boundary matches.
    expect(threadZodSchema.parse({ key: "x".repeat(255) }).key).toHaveLength(
      255,
    );
    expect(() => threadZodSchema.parse({ key: "" })).toThrow();
    expect(() => threadZodSchema.parse({ key: "x".repeat(256) })).toThrow();
    expect(() => threadZodSchema.parse({})).toThrow();
    expect(() => threadZodSchema.parse({ key: 7 })).toThrow();
  });
});

describe("listThreadsZodSchema", () => {
  it("IS the flat list schema — the same input vocabulary, no drift", () => {
    // Same object, not a copy (validator.ts decision): the grouped list
    // and the flat list can never diverge in bounds/defaults.
    expect(listThreadsZodSchema).toBe(listEmailMessagesZodSchema);
    const parsed = listThreadsZodSchema.parse({});
    expect(parsed.mailbox).toBe("INBOX");
    expect(parsed.limit).toBe(50);
  });
});