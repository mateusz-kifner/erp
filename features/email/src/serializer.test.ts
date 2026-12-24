// Offline unit tests for the §3.5 secret-stripping serializer (step
// 6.4 S2). Pure function — no DB.
import { describe, expect, it } from "vitest";

import { toPublicEmailCredential } from "./serializer";
import type { EmailCredential } from "./validator";

const base = {
  id: 1,
  host: "imap.example.com",
  port: 993,
  user: "demo@example.com",
  protocol: "imap",
  secure: true,
  authType: "password",
  smtpHost: null,
  smtpPort: null,
  smtpSecure: null,
  signature: null,
  createdAt: new Date("2026-12-01T00:00:00.000Z"),
  updatedAt: new Date("2026-12-01T00:00:00.000Z"),
  createdById: null,
  updatedById: null,
} satisfies Omit<EmailCredential, "password">;

describe("toPublicEmailCredential", () => {
  it("omits the password and reports hasPassword=true when set", () => {
    const public_ = toPublicEmailCredential({
      ...base,
      password: "s3cret",
    });
    expect(public_).not.toHaveProperty("password");
    expect(public_.hasPassword).toBe(true);
    // Everything else survives (id/user are what the UI keys on).
    expect(public_.id).toBe(1);
    expect(public_.user).toBe("demo@example.com");
    expect(public_.host).toBe("imap.example.com");
  });

  it("reports hasPassword=false for null and empty passwords", () => {
    expect(
      toPublicEmailCredential({ ...base, password: null }).hasPassword,
    ).toBe(false);
    expect(
      toPublicEmailCredential({ ...base, password: "" }).hasPassword,
    ).toBe(false);
  });

  it("does not mutate the input row", () => {
    const row: EmailCredential = { ...base, password: "s3cret" };
    toPublicEmailCredential(row);
    expect(row.password).toBe("s3cret");
  });
});