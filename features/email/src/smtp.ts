// Step 6.4 stage S6 (docs/step6-email-modernization-plan.md §7 row S6,
// §4.4, §8 risk 3): the SMTP send layer.
//
// - Per-credential transport from the `smtp_host/smtp_port/smtp_secure`
//   columns (§3.4), with the app-level `EMAIL_SERVER_*` magic-link
//   transport shape (apps/web auth-email.ts) as the fallback when the
//   credential carries no SMTP config (§8 risk 3: neither configured =>
//   the caller fails with a clear PRECONDITION_FAILED).
// - XOAUTH2 auth for oauth2 credentials — the §5.3 step 3 CONSUMER side:
//   the nodemailer transport asks the registered access-token provider
//   (stage S11 registers the decrypting `getAccessToken` over
//   `email_oauth_tokens`); this module never sees a stored OAuth secret.
// - Two registration seams, both in the established serverOps pattern
//   (features/email-message/src/serverOps.ts):
//   * the ACCESS-TOKEN provider (production seam — S11 registers it;
//     with none registered an oauth2 credential fails loudly instead of
//     silently falling back to the empty password),
//   * the TRANSPORT FACTORY (test seam — the plan's S6 proof bar is
//     "unit tests with an injected fake transport factory"; offline
//     tests register a recording fake, production never does and gets
//     the real `nodemailer.createTransport`).
//
// nodemailer is pinned at 10.6.8 to match apps/web (the version the
// magic-link transport uses today; §8 risk 8 — the root's 6.9.14 stays
// for better-auth). The package ships its own type declarations.
//
// Env reading: `EMAIL_SERVER_*` lives in apps/web's env contract, which
// this package cannot import (dependency direction); the flag is read
// straight from `process.env` — the `isClamEnabled()` precedent
// (./imap/config.ts).
import { createTransport } from "nodemailer";
import type { SendMailOptions, SentMessageInfo } from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import Logger from "js-logger";

import type { EmailCredential } from "./validator";

/** Why a credential could not produce a usable transport. */
export type SmtpNotConfiguredReason =
  /** No `smtp_*` config on the credential AND no `EMAIL_SERVER_*` fallback (§8 risk 3). */
  | "no-smtp-config"
  /** oauth2 credential but no access-token provider registered (S11 owns it). */
  | "no-token-provider"
  /** oauth2 credential whose provider returned no token (reconnect needed). */
  | "no-access-token";

/**
 * The send-blocking configuration errors. The send pipeline maps these
 * to tRPC PRECONDITION_FAILED with the message verbatim (actionable:
 * "configure the credential's SMTP fields or the app-level EMAIL_SERVER_*").
 */
export class SmtpNotConfiguredError extends Error {
  readonly reason: SmtpNotConfiguredReason;

  constructor(reason: SmtpNotConfiguredReason, message: string) {
    super(message);
    this.name = "SmtpNotConfiguredError";
    this.reason = reason;
  }
}

/** The resolved nodemailer transport options for one credential. */
export interface ResolvedSmtpTransportOptions {
  host: string;
  port: number;
  secure: boolean;
  auth:
    | { user: string; pass: string }
    | { type: "OAuth2"; user: string; accessToken: string };
}

// ---------------------------------------------------------------------------
// Seams (serverOps registration pattern — module-level, idempotent,
// re-registration replaces).
// ---------------------------------------------------------------------------

/**
 * The XOAUTH2 access-token provider (§5.3 step 3): given a credential
 * id, the current Google access token or null. Stage S11 registers the
 * decrypting reader over `email_oauth_tokens`; the same token serves
 * SMTP XOAUTH2 here and IMAP XOAUTH2 over imapflow (§5.2).
 */
export type SmtpAccessTokenProvider = (
  credentialId: number,
) => Promise<string | null>;

let accessTokenProvider: SmtpAccessTokenProvider | null = null;

/** Register (or, with `null`, unregister) the access-token provider. */
export function registerSmtpAccessTokenProvider(
  provider: SmtpAccessTokenProvider | null,
): void {
  accessTokenProvider = provider;
}

/** The currently registered access-token provider, or null. */
export function getSmtpAccessTokenProvider(): SmtpAccessTokenProvider | null {
  return accessTokenProvider;
}

/**
 * The minimal transport surface the send path uses — `nodemailer`'s
 * `Transporter.sendMail` shape. Fakes (tests) implement just this.
 */
export interface SmtpTransport {
  sendMail(data: SendMailOptions): Promise<SentMessageInfo>;
}

/** Builds the transport for resolved options (tests inject a fake). */
export type SmtpTransportFactory = (
  options: ResolvedSmtpTransportOptions,
) => SmtpTransport | Promise<SmtpTransport>;

let transportFactory: SmtpTransportFactory | null = null;

/** Register (or, with `null`, unregister) a transport factory (test seam). */
export function registerSmtpTransportFactory(
  factory: SmtpTransportFactory | null,
): void {
  transportFactory = factory;
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/**
 * TLS-by-port convention: nodemailer itself defaults `secure` to true
 * only for port 465 (smtp-connection: "if secure option is not set but
 * port is 465, then default to secure"), and 587 is the STARTTLS
 * submission port — both defaults below mirror it.
 */
const TLS_PORT = 465;
const SUBMISSION_PORT = 587;

/** The app-level `EMAIL_SERVER_*` fallback (§8 risk 3), or null. */
function readAppLevelSmtpConfig(): { host: string; port: number } | null {
  const host = process.env.EMAIL_SERVER_HOST?.trim();
  if (!host) return null;
  // auth-email.ts parses the same var; an unset/invalid port falls back
  // to the TLS port rather than handing nodemailer a NaN (recorded).
  const parsed = Number.parseInt(process.env.EMAIL_SERVER_PORT ?? "", 10);
  const port =
    Number.isInteger(parsed) && parsed > 0 && parsed <= 65535
      ? parsed
      : TLS_PORT;
  return { host, port };
}

/**
 * The transport options for one credential, or null when NOTHING is
 * configured (no `smtp_*` host AND no `EMAIL_SERVER_HOST` — the caller
 * maps that to PRECONDITION_FAILED, §8 risk 3).
 *
 * Port/secure defaults when the credential sets only one of the two
 * (recorded): `secure ?? (port ?? 465) === 465` and
 * `port ?? (secure ? 465 : 587)` — the nodemailer TLS-by-port
 * convention; both unset => 465/secure (the legacy `secure` column's
 * default-true posture).
 */
export async function resolveSmtpTransportOptions(
  credential: EmailCredential,
): Promise<ResolvedSmtpTransportOptions | null> {
  const user = credential.user ?? "";
  const smtpHost = credential.smtpHost?.trim();

  if (smtpHost) {
    const secure =
      credential.smtpSecure ??
      (credential.smtpPort ?? TLS_PORT) === TLS_PORT;
    const port = credential.smtpPort ?? (secure ? TLS_PORT : SUBMISSION_PORT);

    if (credential.authType === "oauth2") {
      // §5.3 step 3 consumer side — the token comes from the registered
      // provider (S11), never from a stored password column.
      const provider = accessTokenProvider;
      if (!provider) {
        throw new SmtpNotConfiguredError(
          "no-token-provider",
          "Google OAuth send is not configured on this server — no access-token provider is registered",
        );
      }
      const accessToken = await provider(credential.id);
      if (!accessToken) {
        throw new SmtpNotConfiguredError(
          "no-access-token",
          `No access token for ${user || "the credential"} — reconnect the Google account in settings`,
        );
      }
      return {
        host: smtpHost,
        port,
        secure,
        auth: { type: "OAuth2", user, accessToken },
      };
    }

    return {
      host: smtpHost,
      port,
      secure,
      auth: { user, pass: credential.password ?? "" },
    };
  }

  const fallback = readAppLevelSmtpConfig();
  if (!fallback) return null;

  // The magic-link transport shape (apps/web auth-email.ts): host/port/
  // user/pass from the env; `secure` follows the port convention.
  return {
    ...fallback,
    secure: fallback.port === TLS_PORT,
    auth: {
      user: process.env.EMAIL_SERVER_USER ?? "",
      pass: process.env.EMAIL_SERVER_PASSWORD ?? "",
    },
  };
}

/**
 * The From address for one send (recorded):
 * - per-credential SMTP => the credential's `user` (the mailbox account;
 *   v1 has no display names — the address-table follow-up, §2 row 32);
 * - app-level fallback => `EMAIL_FROM` when set (the app may only send
 *   from its own address through that relay), else the credential user.
 */
export function resolveFromAddress(credential: EmailCredential): string {
  const smtpHost = credential.smtpHost?.trim();
  if (smtpHost) return credential.user ?? "";
  return process.env.EMAIL_FROM?.trim() || credential.user || "";
}

// ---------------------------------------------------------------------------
// Message build + send
// ---------------------------------------------------------------------------

/** One composed message, header-complete (the pipeline's output shape). */
export interface SmtpMessage {
  from: string;
  /** Addresses joined with ", " (the To header / `to` column shape). */
  to: string;
  subject: string;
  html?: string | null;
  text?: string | null;
  inReplyTo?: string | null;
  /** References chain, oldest first (the S5 handoff shape). */
  references?: string[] | null;
  /** Generated Message-ID — set explicitly so the Sent row and the wire copy agree. */
  messageId: string;
  date: Date;
  /**
   * Compose attachments. Stage S8 wires `files` rows into buffers and
   * hands them here (§7 row S8); the transport carries them from day one
   * so S8 is pure wiring.
   */
  attachments?: NonNullable<SendMailOptions["attachments"]>;
}

function toSendMailOptions(message: SmtpMessage): SendMailOptions {
  return {
    from: message.from,
    to: message.to,
    subject: message.subject,
    ...(message.html ? { html: message.html } : {}),
    ...(message.text ? { text: message.text } : {}),
    ...(message.inReplyTo ? { inReplyTo: message.inReplyTo } : {}),
    ...(message.references && message.references.length > 0
      ? { references: message.references }
      : {}),
    messageId: message.messageId,
    date: message.date,
    ...(message.attachments && message.attachments.length > 0
      ? { attachments: message.attachments }
      : {}),
  };
}

/**
 * The RFC 822 raw message for the best-effort IMAP APPEND (./imap/append.ts).
 * Built with nodemailer's own mail-composer from the SAME options as
 * sendMail — recorded: the two builds are semantically identical but may
 * differ in MIME boundary (each build generates its own); harmless for a
 * server-side Sent-folder copy.
 */
export async function buildRawMessage(message: SmtpMessage): Promise<Buffer> {
  const composer = new MailComposer(toSendMailOptions(message));
  return composer.compile().build();
}

/**
 * Send one message over the credential's transport. Throws
 * `SmtpNotConfiguredError` when nothing is configured (the caller maps
 * it to PRECONDITION_FAILED) and on delivery failure (rejected/pending
 * recipients — the auth-email.ts failure check); other transport errors
 * propagate for the caller's sanitized mapping.
 */
export async function sendSmtpMessage(
  credential: EmailCredential,
  message: SmtpMessage,
): Promise<SentMessageInfo> {
  const options = await resolveSmtpTransportOptions(credential);
  if (!options) {
    throw new SmtpNotConfiguredError(
      "no-smtp-config",
      "No SMTP configured for this credential — set the credential's smtp_host or the app-level EMAIL_SERVER_HOST",
    );
  }

  const transport = transportFactory
    ? await transportFactory(options)
    : createTransport(options);

  const info = await transport.sendMail(toSendMailOptions(message));

  // auth-email.ts precedent: rejected/pending recipients are a failure.
  const failed = (info.rejected ?? [])
    .concat(info.pending ?? [])
    .filter(Boolean);
  if (failed.length > 0) {
    throw new Error(
      `Email(s) (${failed.join(", ")}) could not be sent`,
    );
  }
  Logger.info(`email send: message ${message.messageId} accepted`);
  return info;
}