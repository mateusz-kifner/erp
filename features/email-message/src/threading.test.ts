// Offline unit tests for the threading key derivation (step 6.4 S2;
// plan §3.1 thread_key, §9 S5 normalization bar: Re:/Fw:/Od:/case/
// whitespace) and the reply-header rule (S5 handoff, moved here from
// features/email/src/send.test.ts in S7 when buildReplyHeaders joined
// this module). Pure functions — no DB, no network.
import { describe, expect, it } from "vitest";

import {
  buildReplyHeaders,
  deriveThreadKey,
  firstReference,
  normalizeSubject,
  stripSubjectPrefixes,
} from "./threading";

describe("normalizeSubject", () => {
  it("strips a single EN reply prefix and case-folds", () => {
    expect(normalizeSubject("Re: Order confirmation")).toBe(
      "order confirmation",
    );
    expect(normalizeSubject("RE: Order confirmation")).toBe(
      "order confirmation",
    );
  });

  it("strips stacked and localized prefixes", () => {
    expect(normalizeSubject("Re: Fwd: Order confirmation")).toBe(
      "order confirmation",
    );
    expect(normalizeSubject("Fwd: Fwd: Weekly report")).toBe("weekly report");
    expect(normalizeSubject("Odp: Zamówienie")).toBe("zamówienie");
    expect(normalizeSubject("AW: Angebot")).toBe("angebot");
  });

  it("collapses whitespace runs and trims", () => {
    expect(normalizeSubject("  Weekly    report\t2026 ")).toBe(
      "weekly report 2026",
    );
  });

  it("leaves a subject without prefixes intact", () => {
    expect(normalizeSubject("Order confirmation")).toBe("order confirmation");
  });

  it("returns null for empty-ish input (never the empty-string key)", () => {
    expect(normalizeSubject(null)).toBeNull();
    expect(normalizeSubject(undefined)).toBeNull();
    expect(normalizeSubject("")).toBeNull();
    expect(normalizeSubject("   ")).toBeNull();
  });

  it("does not strip a prefix-looking word without the colon", () => {
    expect(normalizeSubject("Revenue report")).toBe("revenue report");
  });
});

describe("stripSubjectPrefixes — the S13 compose prefill rule", () => {
  it("strips prefixes but keeps case and inner whitespace (display-safe)", () => {
    expect(stripSubjectPrefixes("Re: Order Confirmation")).toBe(
      "Order Confirmation",
    );
    expect(stripSubjectPrefixes("  Weekly    report\t2026 ")).toBe(
      "Weekly    report\t2026",
    );
  });

  it("strips stacked and localized prefixes", () => {
    expect(stripSubjectPrefixes("Re: Fwd: Order Confirmation")).toBe(
      "Order Confirmation",
    );
    expect(stripSubjectPrefixes("Odp: Zamówienie")).toBe("Zamówienie");
    expect(stripSubjectPrefixes("AW: Angebot")).toBe("Angebot");
  });

  it("leaves prefix-less subjects intact", () => {
    expect(stripSubjectPrefixes("Order Confirmation")).toBe(
      "Order Confirmation",
    );
  });

  it("returns null for empty-ish input", () => {
    expect(stripSubjectPrefixes(null)).toBeNull();
    expect(stripSubjectPrefixes(undefined)).toBeNull();
    expect(stripSubjectPrefixes("")).toBeNull();
    expect(stripSubjectPrefixes("   ")).toBeNull();
  });

  it("does not strip a prefix-looking word without the colon", () => {
    expect(stripSubjectPrefixes("Revenue report")).toBe("Revenue report");
  });
});

describe("firstReference", () => {
  it("takes the first token of the array form", () => {
    expect(
      firstReference(["<root@fake.local>", "<mid@fake.local>"]),
    ).toBe("<root@fake.local>");
  });

  it("takes the first token of the raw-string form", () => {
    expect(firstReference("<root@fake.local> <mid@fake.local>")).toBe(
      "<root@fake.local>",
    );
  });

  it("returns null for empty input", () => {
    expect(firstReference(null)).toBeNull();
    expect(firstReference(undefined)).toBeNull();
    expect(firstReference([])).toBeNull();
    expect(firstReference("")).toBeNull();
  });
});

describe("deriveThreadKey", () => {
  const root = {
    messageId: "<order-confirmation@fake.local>",
    subject: "Order confirmation",
  };
  const reply = {
    messageId: "<weekly-report@fake.local>",
    subject: "Re: Order confirmation",
    messageReferences: [
      "<order-confirmation@fake.local>",
      "<weekly-report@fake.local>",
    ],
  };

  it("keys a reply on its first reference", () => {
    expect(deriveThreadKey(reply)).toBe("<order-confirmation@fake.local>");
  });

  it("keys a root on its OWN Message-ID — the §3.1 fix", () => {
    // Plan-literal (firstReference ?? normalizedSubject) would give the
    // root "order confirmation" and never group it with its reply.
    expect(deriveThreadKey(root)).toBe("<order-confirmation@fake.local>");
  });

  it("groups a root with its replies under one key", () => {
    expect(deriveThreadKey(root)).toBe(deriveThreadKey(reply));
  });

  it("falls back to the normalized subject when there is no Message-ID", () => {
    expect(
      deriveThreadKey({ subject: "  Re:   Order   confirmation " }),
    ).toBe("order confirmation");
  });

  it("returns null when there is nothing to group on", () => {
    expect(deriveThreadKey({})).toBeNull();
    expect(deriveThreadKey({ subject: "   " })).toBeNull();
  });

  it("keys a draft (no Message-ID) on its normalized subject — the S7 draft shape", () => {
    // The seeded draft's exact branch: a draft carries no Message-ID
    // until send assigns one (§4.4), so its pre-send key is the
    // normalized subject (the seed computes it through this module).
    expect(
      deriveThreadKey({ messageId: null, subject: "Kubiki z logo — robocza odpowiedź" }),
    ).toBe("kubiki z logo — robocza odpowiedź");
  });
});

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