// Offline unit tests for the step 6.4 S6 send pipeline's pure parts
// (docs/step6-email-modernization-plan.md §7 row S6): the Message-ID
// generation and the zod compose boundary (the "validation denials"
// half of the stage proof). The reply-header rule's tests moved to
// ./threading.test.ts in S7 (buildReplyHeaders now lives in
// @bluevoid/email-message/threading — the draft path shares it). The
// full pipeline (SMTP send + Sent persistence) is proven by the gated
// integration suite (./router.send.integration.test.ts) — these tests
// need no DB and no transport.
import { describe, expect, it } from "vitest";

import { generateMessageId } from "./send";
import { sendEmailZodSchema } from "./validator";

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

  it("accepts an optional draftId / replyToMessageId (S7/S5 consumption inputs)", () => {
    // S7: send consumes a draft row (§4.4) — the id is optional.
    expect(sendEmailZodSchema.safeParse({ ...valid, draftId: 42 }).success).toBe(
      true,
    );
    // S5: reply threading — carried, not rejected, alongside draftId.
    expect(
      sendEmailZodSchema.safeParse({ ...valid, draftId: 42, replyToMessageId: 7 })
        .success,
    ).toBe(true);
    // Non-positive / non-integer ids never parse (the row-id shape).
    expect(
      sendEmailZodSchema.safeParse({ ...valid, draftId: 0 }).success,
    ).toBe(false);
    expect(
      sendEmailZodSchema.safeParse({ ...valid, draftId: -1 }).success,
    ).toBe(false);
    expect(
      sendEmailZodSchema.safeParse({ ...valid, draftId: 1.5 }).success,
    ).toBe(false);
  });

  // -------------------------------------------------------------------------
  // S8 (docs/step6-email-modernization-plan.md §7 row S8): the compose
  // attachment boundary — references to already-uploaded files. The
  // server-side resolution (token capability, total-size cap, buffers)
  // lives in ./attachments.ts; these tests pin the payload shape.
  // -------------------------------------------------------------------------

  describe("S8 attachment references", () => {
    it("accepts references with and without a token, and no attachments at all", () => {
      expect(
        sendEmailZodSchema.safeParse({
          ...valid,
          attachments: [
            { fileId: 12, token: "seed-token-gated" },
            { fileId: 13 }, // public file (empty token) — token optional
          ],
        }).success,
      ).toBe(true);
      expect(sendEmailZodSchema.safeParse(valid).success).toBe(true);
    });

    it("rejects more references than the cap (10 — mirrors MAX_TO_ADDRESSES)", () => {
      const many = Array.from({ length: 11 }, (_, i) => ({ fileId: i + 1 }));
      expect(
        sendEmailZodSchema.safeParse({ ...valid, attachments: many }).success,
      ).toBe(false);
      // The cap itself parses.
      expect(
        sendEmailZodSchema.safeParse({
          ...valid,
          attachments: many.slice(0, 10),
        }).success,
      ).toBe(true);
    });

    it("rejects non-positive / non-integer fileIds and over-width tokens", () => {
      expect(
        sendEmailZodSchema.safeParse({
          ...valid,
          attachments: [{ fileId: 0 }],
        }).success,
      ).toBe(false);
      expect(
        sendEmailZodSchema.safeParse({
          ...valid,
          attachments: [{ fileId: 1.5 }],
        }).success,
      ).toBe(false);
      expect(
        sendEmailZodSchema.safeParse({
          ...valid,
          attachments: [{ fileId: 1, token: "x".repeat(33) }],
        }).success,
      ).toBe(false);
    });

    it("strips unknown keys inside a reference (plain-object boundary)", () => {
      const result = sendEmailZodSchema.safeParse({
        ...valid,
        attachments: [{ fileId: 1, size: 999, evil: true }],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.attachments?.[0]).toEqual({ fileId: 1 });
      }
    });
  });
});