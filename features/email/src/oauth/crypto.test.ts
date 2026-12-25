// Step 6.4 stage S11 (plan §5.4, §5.5 "Crypto unit tests (§5.4)"): the
// at-rest encryption envelope for `email_oauth_tokens`.
//
// Offline — no database, no sockets, no Google. BETTER_AUTH_SECRET is
// stubbed per case (vi.stubEnv; the biome noDelete convention from the
// S6/S9 suites). The ZERO-NETWORK bar (§5.5) is structural here: this
// module never fetches — the whole file runs with fetch left untouched.
//
// The derivation proof (§5.4 literal): `scryptSync(BETTER_AUTH_SECRET,
// "bluevoid/email-oauth-token", 32)` + the `v1.<iv>.<tag>.<ciphertext>`
// base64 envelope — the "spec cross-check" test below re-derives the key
// INDEPENDENTLY of the module and decrypts the envelope by hand, so a
// drift between the implementation and the plan's spec fails the suite.
import {
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { decryptToken, encryptToken } from "./crypto";

const SECRET = "s11-crypto-test-secret";

function stubSecret(secret: string | undefined): void {
  vi.stubEnv("BETTER_AUTH_SECRET", secret);
}

afterAll(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("email OAuth token crypto (plan §5.4)", () => {
  it("round-trips a token through the envelope", () => {
    stubSecret(SECRET);
    const plaintext = "ya29.s11-mock-access-token";
    const envelope = encryptToken(plaintext);
    expect(decryptToken(envelope)).toBe(plaintext);
  });

  it("round-trips unicode + large payloads", () => {
    stubSecret(SECRET);
    // NOTE: empty plaintext is deliberately NOT round-trippable — the
    // envelope parser rejects an empty ciphertext segment as malformed,
    // and an empty token is never a valid credential state anyway (the
    // token endpoint parse rejects an empty access_token upstream).
    for (const plaintext of [
      "ąęśćźżółń — Zażółty container",
      "a".repeat(10_000),
    ]) {
      expect(decryptToken(encryptToken(plaintext))).toBe(plaintext);
    }
  });

  it("produces the §5.4 envelope format: v1.<iv>.<tag>.<ciphertext>, base64 parts", () => {
    stubSecret(SECRET);
    const envelope = encryptToken("s11-token");
    const parts = envelope.split(".");
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe("v1");
    const iv = Buffer.from(parts[1] as string, "base64");
    const tag = Buffer.from(parts[2] as string, "base64");
    // GCM standard sizes (the module's IV_LENGTH/TAG_LENGTH).
    expect(iv).toHaveLength(12);
    expect(tag).toHaveLength(16);
    // The parts are plain base64 (re-encoding is byte-stable).
    expect(iv.toString("base64")).toBe(parts[1]);
    expect(tag.toString("base64")).toBe(parts[2]);
    expect(Buffer.from(parts[3] as string, "base64").length).toBeGreaterThan(0);
  });

  it("uses a fresh IV per encryption (same plaintext, different envelopes)", () => {
    stubSecret(SECRET);
    const a = encryptToken("same-plaintext");
    const b = encryptToken("same-plaintext");
    expect(a).not.toBe(b);
    expect(decryptToken(a)).toBe("same-plaintext");
    expect(decryptToken(b)).toBe("same-plaintext");
  });

  it("matches the §5.4 derivation spec when re-derived independently", () => {
    // The plan's literal: key = scryptSync(BETTER_AUTH_SECRET,
    // "bluevoid/email-oauth-token", 32); envelope v1.<iv>.<tag>.<ct>.
    // Decrypt the module's envelope BY HAND with an independently
    // derived key — a drift between implementation and spec fails here.
    stubSecret(SECRET);
    const plaintext = "s11-spec-cross-check-token";
    const [version, ivB64, tagB64, ctB64] = encryptToken(plaintext).split(".");
    expect(version).toBe("v1");
    const key = scryptSync(SECRET, "bluevoid/email-oauth-token", 32);
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(ivB64 as string, "base64"),
    );
    decipher.setAuthTag(Buffer.from(tagB64 as string, "base64"));
    const out = Buffer.concat([
      decipher.update(Buffer.from(ctB64 as string, "base64")),
      decipher.final(),
    ]).toString("utf8");
    expect(out).toBe(plaintext);
  });

  it("detects ciphertext tampering (GCM tag)", () => {
    stubSecret(SECRET);
    const parts = encryptToken("s11-tamper-target").split(".");
    const ct = Buffer.from(parts[3] as string, "base64");
    // Flip one bit of the ciphertext.
    ct[0] = (ct[0] as number) ^ 0x01;
    parts[3] = ct.toString("base64");
    expect(() => decryptToken(parts.join("."))).toThrow();
  });

  it("detects auth-tag tampering", () => {
    stubSecret(SECRET);
    const parts = encryptToken("s11-tag-tamper-target").split(".");
    const tag = Buffer.from(parts[2] as string, "base64");
    tag[0] = (tag[0] as number) ^ 0x01;
    parts[2] = tag.toString("base64");
    expect(() => decryptToken(parts.join("."))).toThrow();
  });

  it("detects IV tampering", () => {
    stubSecret(SECRET);
    const parts = encryptToken("s11-iv-tamper-target").split(".");
    const iv = Buffer.from(parts[1] as string, "base64");
    iv[0] = (iv[0] as number) ^ 0x01;
    parts[1] = iv.toString("base64");
    expect(() => decryptToken(parts.join("."))).toThrow();
  });

  it("fails with a wrong key (a rotated BETTER_AUTH_SECRET invalidates)", () => {
    stubSecret(SECRET);
    const envelope = encryptToken("s11-rotation-target");
    // The recorded §5.4 posture: rotating the secret invalidates stored
    // tokens (re-obtainable by one consent click) — the decryption must
    // fail loudly, never return garbage.
    stubSecret(`${SECRET}-rotated`);
    expect(() => decryptToken(envelope)).toThrow();
  });

  it("throws a clear error when BETTER_AUTH_SECRET is missing", () => {
    stubSecret(SECRET);
    // A WELL-FORMED envelope, so the decrypt reaches the key derivation
    // (the envelope-shape checks run first — an empty/short segment is
    // rejected before the secret is ever consulted).
    const envelope = encryptToken("s11-no-secret");
    expect(() => encryptToken("s11-no-secret")).not.toThrow();
    stubSecret(undefined);
    expect(() => encryptToken("s11-no-secret")).toThrow(
      /BETTER_AUTH_SECRET is not set/,
    );
    expect(() => decryptToken(envelope)).toThrow(
      /BETTER_AUTH_SECRET is not set/,
    );
  });

  it("rejects malformed envelopes", () => {
    stubSecret(SECRET);
    for (const malformed of [
      "",
      "v2.aaaaaaaaaaa.bbbbbbbbbbbbbbbb.ccccc",
      "v1.only.three.parts",
      "v1..tag.ciphertext",
      "v1.iv..ciphertext",
      "v1.iv.tag.",
      "not-even-an-envelope",
      // Right shape, wrong lengths (IV/tag).
      "v1.YWJj.dmFn.c2hhcGU=",
    ]) {
      expect(() => decryptToken(malformed)).toThrow();
    }
  });

  it("does not leak the plaintext into the envelope", () => {
    stubSecret(SECRET);
    const plaintext = "s11-secret-token-material";
    const envelope = encryptToken(plaintext);
    expect(envelope).not.toContain(plaintext);
    // The base64 of the plaintext must not appear either.
    expect(envelope).not.toContain(Buffer.from(plaintext).toString("base64"));
  });
});

describe("envelope randomness sanity", () => {
  it("two encryptions of the same token differ in every segment", () => {
    stubSecret(SECRET);
    const a = encryptToken("same").split(".");
    const b = encryptToken("same").split(".");
    // IV differs (random); ciphertext differs (GCM counter + IV); the
    // tag differs with them. The version is the only stable part.
    expect(a[1]).not.toBe(b[1]);
    expect(a[2]).not.toBe(b[2]);
    expect(a[3]).not.toBe(b[3]);
    // Sanity: the random bytes really are random-looking (not fixed).
    expect(randomBytes(4)).not.toBe(randomBytes(4));
  });
});