// Offline unit tests for the step 6.4 S6 send pipeline's pure parts
// (docs/step6-email-modernization-plan.md §7 row S6): the S5-handoff
// reply-header rule, the Message-ID generation, and the zod compose
// boundary (the "validation denials" half of the stage proof). The
// full pipeline (SMTP send + Sent persistence) is proven by the gated
// integration suite (./router.send.integration.test.ts) — these tests
// need no DB and no transport.
import { describe, expect, it } from "vitest";

import {
  buildReplyHeaders,
  generateMessageId,
} from "./send";
import { sendEmailZodSchema } from "./validator";

describe("buildReplyHeaders — the S5 handoff rule", () => {
  it("References = target chain + target's Message-ID, oldest first", () => {
    const headers = buildReplyHeaders({
      messageId: "<reply@example.invalid>",
      messageReferences: "<root@example.invalid> <first-reply@example.invalid>",
    });
    expect(headers.inReplyTo).toBe("<reply@example.invalid>");
    expect(headers.references).toEqual([
      "<root@example.invalid>",
      "<first-reply@example.invalid>",
      "<reply@example.invalid>",
    ]);
  });

  it("a root message (no references) contributes just its own ID", () => {
    const headers = buildReplyHeaders({
      messageId: "<root@example.invalid>",
      messageReferences: null,
    });
    expect(headers.inReplyTo).toBe("<root@example.invalid>");
    expect(headers.references).toEqual(["<root@example.invalid>"]);
  });

  it("deduplicates a target whose chain already carries its own ID", () => {
    const headers = buildReplyHeaders({
      messageId: "<root@example.invalid>",
      messageReferences: "<root@example.invalid>",
    });
    expect(headers.references).toEqual(["<root@example.invalid>"]);
  });

  it("a target WITHOUT a Message-ID contributes no In-Reply-To, keeps its chain", () => {
    const headers = buildReplyHeaders({
      messageId: null,
      messageReferences: "<root@example.invalid>",
    });
    expect(headers.inReplyTo).toBeNull();
    expect(headers.references).toEqual(["<root@example.invalid>"]);
  });

  it("an ID-less, chain-less target yields empty headers (subject key downstream)", () => {
    const headers = buildReplyHeaders({
      messageId: null,
      messageReferences: null,
    });
    expect(headers.inReplyTo).toBeNull();
    expect(headers.references).toEqual([]);
  });
});

describe("generateMessageId", () => {
  it("produces a well-formed <uuid@domain> ID from the From address", () => {
    const id = generateMessageId("demo@example.invalid");
    expect(id).toMatch(/^<[0-9a-f-]{36}@example\.invalid>$/);
  });

  it("is angle-bracket safe with a display name", () => {
    const id = generateMessageId("Biuro <demo@example.invalid>");
    expect(id).toMatch(/^<[0-9a-f-]{36}@example\.invalid>$/);
  });

  it("falls back to a stable domain when the From carries none", () => {
    const id = generateMessageId("no-at-sign");
    expect(id).toMatch(/^<[0-9a-f-]{36}@bluevoid\.local>$/);
  });

  it("generates unique IDs", () => {
    const ids = new Set(
      Array.from({ length: 20 }, () => generateMessageId("demo@example.invalid")),
    );
    expect(ids.size).toBe(20);
  });
});

describe("sendEmailZodSchema — the compose boundary", () => {
  const valid = {
    credentialId: 1,
    to: ["client@example.com"],
    subject: "S6 test",
    html: "<p>Body</p>",
  };

  it("accepts the minimal valid payload (html or text)", () => {
    expect(sendEmailZodSchema.safeParse(valid).success).toBe(true);
    expect(
      sendEmailZodSchema.safeParse({ ...valid, html: undefined, text: "Body" })
        .success,
    ).toBe(true);
  });

  it("rejects a malformed recipient address", () => {
    expect(
      sendEmailZodSchema.safeParse({ ...valid, to: ["not-an-email"] }).success,
    ).toBe(false);
    expect(sendEmailZodSchema.safeParse({ ...valid, to: [] }).success).toBe(
      false,
    );
  });

  it("rejects an empty recipient list and a non-integer credential id", () => {
    expect(sendEmailZodSchema.safeParse({ ...valid, to: [] }).success).toBe(
      false,
    );
    expect(
      sendEmailZodSchema.safeParse({ ...valid, credentialId: 1.5 }).success,
    ).toBe(false);
  });

  it("rejects payloads with no non-empty body alternative", () => {
    expect(
      sendEmailZodSchema.safeParse({ ...valid, html: undefined, text: undefined })
        .success,
    ).toBe(false);
    expect(
      sendEmailZodSchema.safeParse({ ...valid, html: "   ", text: "" }).success,
    ).toBe(false);
  });

  it("bounds subject and the joined recipient list to the column widths", () => {
    expect(
      sendEmailZodSchema.safeParse({ ...valid, subject: "x".repeat(256) })
        .success,
    ).toBe(false);
    // 10 addresses of 30 chars join past varchar(255) => rejected.
    const longAddresses = Array.from(
      { length: 10 },
      (_, i) => `${"a".repeat(24)}${i}@example.com`,
    );
    expect(longAddresses.join(", ").length).toBeGreaterThan(255);
    expect(
      sendEmailZodSchema.safeParse({ ...valid, to: longAddresses }).success,
    ).toBe(false);
  });

  it("rejects more recipients than the cap; unknown keys strip (plain object boundary)", () => {
    const many = Array.from(
      { length: 11 },
      (_, i) => `user${i}@example.com`,
    );
    expect(sendEmailZodSchema.safeParse({ ...valid, to: many }).success).toBe(
      false,
    );
    const result = sendEmailZodSchema.safeParse({
      ...valid,
      cc: ["stray@example.com"], // not part of the v1 boundary (§2 row 32)
    });
    expect(result.success).toBe(true);
    expect(result.success && "cc" in result.data).toBe(false);
  });
});