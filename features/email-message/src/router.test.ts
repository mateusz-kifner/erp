// Offline unit tests for the email-message router surface (step 6.4
// stage S2). No database: the procedure mounting (createCaller shape,
// chat precedent) and the zod input boundaries (defaults, limits,
// cursor shape, search-required-query). The DB-backed behavior proofs
// (keyset pagination, scoping, counts) live in
// router.integration.test.ts, gated on DATABASE_URL — the repo's
// DB-skip convention (features/email imap.test.ts precedent, plan §7).
import { describe, expect, it } from "vitest";

import { emailMessageRouter } from "./router";
import {
  emailListCursorZodSchema,
  listEmailMessagesZodSchema,
  searchEmailMessagesZodSchema,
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