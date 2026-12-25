// Offline unit tests for the step 6.4 S6 SMTP send layer
// (docs/step6-email-modernization-plan.md §7 row S6 — "unit tests with
// an injected fake transport factory (asserts recipients/headers/
// attachments); fallback-path test; no network").
//
// NO network, NO database, NO real nodemailer transport: the transport
// factory seam (./smtp.ts — the plan's injected-fake-transport-factory
// convention, the serverOps registration pattern) records everything
// the real transport would have received. The env-fallback tests stub
// process.env (the EMAIL_SERVER_* vars live in apps/web's env contract,
// which this package reads via process.env — the isClamEnabled
// precedent, ./imap/config.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SendMailOptions, SentMessageInfo } from "nodemailer";

import {
  buildRawMessage,
  registerSmtpAccessTokenProvider,
  registerSmtpTransportFactory,
  resolveFromAddress,
  resolveSmtpTransportOptions,
  sendSmtpMessage,
  SmtpNotConfiguredError,
  type ResolvedSmtpTransportOptions,
  type SmtpMessage,
  type SmtpTransport,
} from "./smtp";
import type { EmailCredential } from "./validator";

function credential(
  overrides: Partial<EmailCredential> = {},
): EmailCredential {
  return {
    id: 7,
    host: "imap.example.invalid",
    port: 993,
    user: "demo@example.invalid",
    protocol: "imap",
    password: "credential-secret",
    secure: true,
    authType: "password",
    smtpHost: "smtp.example.invalid",
    smtpPort: 465,
    smtpSecure: true,
    signature: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
    updatedAt: new Date("2026-01-01T00:00:00.000Z"),
    createdById: null,
    updatedById: null,
    ...overrides,
  };
}

function message(overrides: Partial<SmtpMessage> = {}): SmtpMessage {
  return {
    from: "demo@example.invalid",
    to: "client@example.com",
    subject: "S6 test",
    html: "<p>Body</p>",
    text: "Body",
    messageId: "<s6-test@example.invalid>",
    date: new Date("2026-12-25T10:00:00.000Z"),
    ...overrides,
  };
}

/** The recording fake transport (the plan's injected fake). */
function recordingTransport(): {
  transport: SmtpTransport;
  sent: SendMailOptions[];
  info: Partial<SentMessageInfo>;
} {
  const sent: SendMailOptions[] = [];
  const info: Partial<SentMessageInfo> = {};
  return {
    sent,
    info,
    transport: {
      async sendMail(data) {
        sent.push(data);
        return {
          envelope: {
            from: String(data.from ?? ""),
            to: [String(data.to ?? "")],
          },
          messageId: String(data.messageId ?? ""),
          accepted: [String(data.to ?? "")],
          rejected: info.rejected ?? [],
          pending: info.pending ?? [],
        };
      },
    },
  };
}

afterEach(() => {
  registerSmtpTransportFactory(null);
  registerSmtpAccessTokenProvider(null);
  // Env stubs (EMAIL_SERVER_* / EMAIL_FROM) are per-test; unstubbing
  // restores the real environment (removing anything the test added).
  vi.unstubAllEnvs();
});

describe("resolveSmtpTransportOptions — per-credential (smtp_* columns)", () => {
  it("resolves host/port/secure/password auth from the smtp_* columns", async () => {
    const options = await resolveSmtpTransportOptions(credential());
    expect(options).toEqual({
      host: "smtp.example.invalid",
      port: 465,
      secure: true,
      auth: { user: "demo@example.invalid", pass: "credential-secret" },
    });
  });

  it("applies the TLS-by-port default matrix (recorded decision)", async () => {
    // Both null => 465/secure (the legacy secure-column posture).
    expect(
      await resolveSmtpTransportOptions(
        credential({ smtpPort: null, smtpSecure: null }),
      ),
    ).toMatchObject({ port: 465, secure: true });
    // Port 587 + secure null => STARTTLS (nodemailer's own convention).
    expect(
      await resolveSmtpTransportOptions(
        credential({ smtpPort: 587, smtpSecure: null }),
      ),
    ).toMatchObject({ port: 587, secure: false });
    // secure true + port null => 465.
    expect(
      await resolveSmtpTransportOptions(
        credential({ smtpPort: null, smtpSecure: true }),
      ),
    ).toMatchObject({ port: 465, secure: true });
    // secure false + port null => 587.
    expect(
      await resolveSmtpTransportOptions(
        credential({ smtpPort: null, smtpSecure: false }),
      ),
    ).toMatchObject({ port: 587, secure: false });
  });

  it("treats an empty smtp_host as unset (falls through to the env fallback)", async () => {
    const options = await resolveSmtpTransportOptions(
      credential({ smtpHost: "  ", smtpPort: null, smtpSecure: null }),
    );
    // No EMAIL_SERVER_HOST stubbed => nothing configured => null.
    expect(options).toBeNull();
  });
});

describe("resolveSmtpTransportOptions — EMAIL_SERVER_* fallback (§8 risk 3)", () => {
  it("returns null when neither the credential nor the env is configured", async () => {
    expect(
      await resolveSmtpTransportOptions(
        credential({ smtpHost: null, smtpPort: null, smtpSecure: null }),
      ),
    ).toBeNull();
  });

  it("falls back to the app-level EMAIL_SERVER_* magic-link transport shape", async () => {
    vi.stubEnv("EMAIL_SERVER_HOST", "smtp.fallback.invalid");
    vi.stubEnv("EMAIL_SERVER_PORT", "587");
    vi.stubEnv("EMAIL_SERVER_USER", "fallback-user");
    vi.stubEnv("EMAIL_SERVER_PASSWORD", "fallback-pass");
    const options = await resolveSmtpTransportOptions(
      credential({ smtpHost: null, smtpPort: null, smtpSecure: null }),
    );
    expect(options).toEqual({
      host: "smtp.fallback.invalid",
      port: 587,
      secure: false, // port convention: TLS only on 465
      auth: { user: "fallback-user", pass: "fallback-pass" },
    });
  });

  it("defaults an unset/invalid EMAIL_SERVER_PORT to 465 (never a NaN port)", async () => {
    vi.stubEnv("EMAIL_SERVER_HOST", "smtp.fallback.invalid");
    vi.stubEnv("EMAIL_SERVER_PORT", "");
    const options = await resolveSmtpTransportOptions(
      credential({ smtpHost: null }),
    );
    expect(options).toMatchObject({
      host: "smtp.fallback.invalid",
      port: 465,
      secure: true,
    });
  });

  it("prefers the credential's smtp_* columns over the env fallback", async () => {
    vi.stubEnv("EMAIL_SERVER_HOST", "smtp.fallback.invalid");
    const options = await resolveSmtpTransportOptions(credential());
    expect(options).toMatchObject({
      host: "smtp.example.invalid",
      port: 465,
    });
  });
});

describe("resolveFromAddress", () => {
  it("uses the credential user for per-credential SMTP", () => {
    expect(resolveFromAddress(credential())).toBe("demo@example.invalid");
  });

  it("uses EMAIL_FROM for the env fallback, else the credential user", () => {
    const noSmtp = credential({ smtpHost: null });
    vi.stubEnv("EMAIL_FROM", "ERP <no-reply@bluevoid.example>");
    expect(resolveFromAddress(noSmtp)).toBe("ERP <no-reply@bluevoid.example>");
    vi.stubEnv("EMAIL_FROM", "  ");
    expect(resolveFromAddress(noSmtp)).toBe("demo@example.invalid");
  });
});

describe("XOAUTH2 auth hook (§5.3 step 3 consumer side)", () => {
  const oauthCredential = () =>
    credential({ authType: "oauth2", password: "", user: "google@example.invalid" });

  it("asks the registered provider for the access token", async () => {
    registerSmtpAccessTokenProvider(async (credentialId) => {
      expect(credentialId).toBe(7);
      return "s6-access-token";
    });
    const options = await resolveSmtpTransportOptions(oauthCredential());
    expect(options?.auth).toEqual({
      type: "OAuth2",
      user: "google@example.invalid",
      accessToken: "s6-access-token",
    });
  });

  it("fails with no-token-provider when no provider is registered", async () => {
    await expect(resolveSmtpTransportOptions(oauthCredential())).rejects.toMatchObject(
      {
        name: "SmtpNotConfiguredError",
        reason: "no-token-provider",
      },
    );
  });

  it("fails with no-access-token when the provider returns null", async () => {
    registerSmtpAccessTokenProvider(async () => null);
    await expect(resolveSmtpTransportOptions(oauthCredential())).rejects.toMatchObject(
      { name: "SmtpNotConfiguredError", reason: "no-access-token" },
    );
  });

  it("never falls back to the password column for oauth2 credentials", async () => {
    // The empty-password trap: an oauth2 credential WITHOUT a provider
    // must fail loudly, not send `pass: ""` as a password login.
    await expect(resolveSmtpTransportOptions(oauthCredential())).rejects.toBeInstanceOf(
      SmtpNotConfiguredError,
    );
  });
});

describe("sendSmtpMessage — injected fake transport factory", () => {
  it("hands the resolved options to the factory and the headers to sendMail", async () => {
    const resolved: ResolvedSmtpTransportOptions[] = [];
    const { transport, sent } = recordingTransport();
    registerSmtpTransportFactory((options) => {
      resolved.push(options);
      return transport;
    });

    await sendSmtpMessage(
      credential(),
      message({
        to: "client@example.com, second@example.com",
        inReplyTo: "<root@example.invalid>",
        references: ["<root@example.invalid>", "<reply@example.invalid>"],
      }),
    );

    // The factory saw the credential's transport config.
    expect(resolved).toHaveLength(1);
    expect(resolved[0]).toMatchObject({
      host: "smtp.example.invalid",
      port: 465,
      secure: true,
    });
    // recipients + headers, exactly as composed.
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      from: "demo@example.invalid",
      to: "client@example.com, second@example.com",
      subject: "S6 test",
      html: "<p>Body</p>",
      text: "Body",
      inReplyTo: "<root@example.invalid>",
      references: ["<root@example.invalid>", "<reply@example.invalid>"],
      messageId: "<s6-test@example.invalid>",
      date: new Date("2026-12-25T10:00:00.000Z"),
    });
  });

  it("omits empty threading/body fields rather than sending empty headers", async () => {
    const { transport, sent } = recordingTransport();
    registerSmtpTransportFactory(() => transport);

    await sendSmtpMessage(
      credential(),
      message({ html: null, text: "Text only", inReplyTo: null, references: [] }),
    );

    expect(sent[0]).toMatchObject({ text: "Text only" });
    expect(sent[0]).not.toHaveProperty("html");
    expect(sent[0]).not.toHaveProperty("inReplyTo");
    expect(sent[0]).not.toHaveProperty("references");
  });

  it("carries attachments through to the transport (S8 wires the buffers)", async () => {
    const { transport, sent } = recordingTransport();
    registerSmtpTransportFactory(() => transport);

    await sendSmtpMessage(
      credential(),
      message({
        attachments: [
          {
            filename: "wycena.pdf",
            content: Buffer.from("pdf-bytes"),
            contentType: "application/pdf",
          },
        ],
      }),
    );

    expect(sent[0]?.attachments).toHaveLength(1);
    expect(sent[0]?.attachments?.[0]).toMatchObject({ filename: "wycena.pdf" });
    // S8: the descriptor is the RESOLVED files row (./attachments.ts) —
    // filename/content/contentType all ride through untouched.
    expect(sent[0]?.attachments?.[0]).toMatchObject({
      content: Buffer.from("pdf-bytes"),
      contentType: "application/pdf",
    });
  });

  it("throws the actionable no-smtp-config error when nothing is configured (and never builds a transport)", async () => {
    let factoryCalls = 0;
    registerSmtpTransportFactory(() => {
      factoryCalls += 1;
      throw new Error("must not be called");
    });

    await expect(
      sendSmtpMessage(
        credential({ smtpHost: null, smtpPort: null, smtpSecure: null }),
        message(),
      ),
    ).rejects.toMatchObject({
      name: "SmtpNotConfiguredError",
      reason: "no-smtp-config",
    });
    expect(factoryCalls).toBe(0);
  });

  it("fails on rejected/pending recipients (the auth-email.ts failure check)", async () => {
    const { transport, info } = recordingTransport();
    info.rejected = ["bounced@example.com"];
    registerSmtpTransportFactory(() => transport);

    await expect(sendSmtpMessage(credential(), message())).rejects.toThrow(
      /bounced@example\.com.*could not be sent/s,
    );
  });
});

describe("buildRawMessage — the APPEND raw build", () => {
  it("builds an RFC 822 buffer carrying the composed headers", async () => {
    const raw = await buildRawMessage(
      message({
        to: "client@example.com",
        inReplyTo: "<root@example.invalid>",
        references: ["<root@example.invalid>"],
        text: "Plain body",
        html: "<p>HTML body</p>",
      }),
    );
    expect(Buffer.isBuffer(raw)).toBe(true);
    const rawText = raw.toString("utf8");
    expect(rawText).toContain("Message-ID: <s6-test@example.invalid>");
    expect(rawText).toContain("In-Reply-To: <root@example.invalid>");
    expect(rawText).toContain("References: <root@example.invalid>");
    expect(rawText).toContain("Subject: S6 test");
    expect(rawText).toContain("client@example.com");
    // multipart/alternative — both body alternatives present.
    expect(rawText).toContain("Plain body");
    expect(rawText).toContain("HTML body");
  });

  // S8 (docs/step6-email-modernization-plan.md §4.4 + §7 row S8): the
  // MailComposer raw build — the APPEND copy's MIME composition — must
  // carry the attachments. buildRawMessage feeds toSendMailOptions into
  // MailComposer, so the descriptors ./attachments.ts resolves ride
  // both builds (sendMail + APPEND) from the same message.
  it("composes attachments into the MIME: multipart/mixed, filenames, content types, base64 payloads (§4.4)", async () => {
    const pdf = Buffer.from("%PDF-1.4 s8 mime proof");
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const raw = await buildRawMessage(
      message({
        attachments: [
          {
            filename: "wycena-kampania-wiosna.pdf",
            content: pdf,
            contentType: "application/pdf",
          },
          { filename: "pixel.png", content: png, contentType: "image/png" },
        ],
      }),
    );
    const rawText = raw.toString("utf8");
    // The body alternatives + attachments => multipart/mixed wrapping
    // the multipart/alternative.
    expect(rawText).toContain("multipart/mixed");
    expect(rawText).toContain("multipart/alternative");
    // Both attachments: filename (Content-Disposition), content type
    // and the base64-encoded payload (short buffers stay unwrapped).
    expect(rawText).toContain("wycena-kampania-wiosna.pdf");
    expect(rawText).toContain("pixel.png");
    expect(rawText).toContain("application/pdf");
    expect(rawText).toContain("image/png");
    expect(rawText).toContain(pdf.toString("base64"));
    expect(rawText).toContain(png.toString("base64"));
    // The headers still ride the composed message.
    expect(rawText).toContain("Message-ID: <s6-test@example.invalid>");
  });
});