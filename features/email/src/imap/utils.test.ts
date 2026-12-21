// Offline unit tests for the ported IMAP helpers (stage D).
// No network, no database: pure functions + a temp-file round trip.
import { describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  bufferToReadable,
  resolveEmailCacheFileName,
  writeStreamAsync,
} from "./utils";

describe("resolveEmailCacheFileName", () => {
  it("builds the legacy cache file name (md5 of the secret, 12 hex chars)", () => {
    const { outputFileName, outputFilePath } = resolveEmailCacheFileName(
      { user: "jan@example.com", pass: "secret" },
      "42",
    );
    // md5("secret") = 5ebe2294ecd0e1f08a760d80a93392e4 → first 12 chars
    expect(outputFileName).toBe(
      "email•jan@example.com•42•5ebe2294ecd0.eml",
    );
    expect(outputFilePath).toBe(`./cache/email/${outputFileName}`);
  });

  it("falls back to the accessToken when no password is set", () => {
    const { outputFileName } = resolveEmailCacheFileName(
      { user: "jan@example.com", accessToken: "tok" },
      "7",
    );
    expect(outputFileName).toContain("•7•");
    expect(outputFileName.endsWith(".eml")).toBe(true);
  });

  it("rejects users containing the forbidden bullet character", () => {
    expect(() =>
      resolveEmailCacheFileName({ user: "jan•x", pass: "p" }, "1"),
    ).toThrow("Forbidden characters in user");
  });

  it("throws when neither password nor accessToken is present", () => {
    expect(() =>
      resolveEmailCacheFileName({ user: "jan@example.com" }, "1"),
    ).toThrow("Cannot generate hash");
  });
});

describe("writeStreamAsync / bufferToReadable", () => {
  it("writes the readable's bytes to the output file", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "bluevoid-email-"));
    try {
      const outPath = path.join(dir, "out.eml");
      const payload = Buffer.from("Subject: test\r\n\r\nbody");
      await writeStreamAsync(outPath, bufferToReadable(payload));
      const written = await readFile(outPath);
      expect(written.equals(payload)).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});