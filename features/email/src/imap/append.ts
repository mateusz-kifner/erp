// Step 6.4 stage S6 (docs/step6-email-modernization-plan.md §3.2, §7 row
// S6): the best-effort IMAP APPEND counterpart of the send pipeline —
// after a successful SMTP send + Sent-row insert, the raw message is
// APPENDed to the server's Sent special-use folder so other mail clients
// see the same copy. "failure logged, never fails the send" (§3.2) —
// every failure path here logs and returns; it never throws.
//
// The session mirrors the server-ops lifecycle (server-ops.ts): one
// connect/logout per invocation (the legacy per-call pattern), bounded
// by SERVER_OP_TIMEOUT_MS so a black-holed IMAP server cannot stretch
// the send response. Destination provisioning reuses S4's
// ensureSpecialUseFolder (RFC 6154 LIST probe + special-use CREATE).
//
// oauth2 credentials: the SAME Google access token serves XOAUTH2 over
// imapflow (§5.2/§5.3 step 3 — "the IMAP client factory and the
// nodemailer transport both ask this function"), so the append asks the
// smtp.ts token-provider seam; with no provider registered (or no token)
// the append is skipped and logged — stage S11 owns the provider and the
// legacy createImapClient XOAUTH2 switch.
import { ImapFlow } from "imapflow";
import Logger from "js-logger";

import { getSmtpAccessTokenProvider } from "../smtp";
import type { EmailCredential } from "../validator";
import { SERVER_OP_TIMEOUT_MS } from "./flags";
import { ensureSpecialUseFolder, SPECIAL_USE_FOLDERS } from "./move";

/** The DB-side Sent folder name (plan §3.2). */
const SENT_MAILBOX = "Sent";

/**
 * APPEND `rawMessage` to the credential account's Sent special-use
 * folder (provisioning it first when missing). Never throws.
 */
export async function appendRawMessageToSentFolder(
  credential: EmailCredential,
  rawMessage: Buffer,
  date?: Date,
): Promise<void> {
  const user = credential.user ?? "";

  let auth: { user: string; pass?: string; accessToken?: string };
  if (credential.authType === "oauth2") {
    const provider = getSmtpAccessTokenProvider();
    const accessToken = provider
      ? await provider(credential.id).catch((error: unknown) => {
          Logger.warn(
            `email send: access-token provider failed for ${user}:`,
            error,
          );
          return null;
        })
      : null;
    if (!accessToken) {
      Logger.warn(
        `email send: no access token for ${user} — Sent APPEND skipped (oauth2 credential)`,
      );
      return;
    }
    auth = { user, accessToken };
  } else {
    auth = { user, pass: credential.password ?? "" };
  }

  const client = new ImapFlow({
    host: credential.host ?? "",
    port: credential.port ?? 993,
    auth,
    secure: credential.secure ?? true,
    logger: Logger,
    // Best-effort session bounds (the server-ops precedent): a
    // black-holed server may only stretch the send response this long.
    connectionTimeout: SERVER_OP_TIMEOUT_MS,
    greetingTimeout: SERVER_OP_TIMEOUT_MS,
    socketTimeout: SERVER_OP_TIMEOUT_MS,
  });

  try {
    await client.connect();
    // RFC 6154 provisioning (S4's ensureSpecialUseFolder — LIST probe,
    // special-use CREATE when missing, best-effort SUBSCRIBE; it never
    // throws and reports the outcome).
    const specialUse = SPECIAL_USE_FOLDERS[SENT_MAILBOX] ?? "\\Sent";
    await ensureSpecialUseFolder(client, SENT_MAILBOX, specialUse);
    await client.append(SENT_MAILBOX, rawMessage, ["\\Seen"], date);
  } catch (error) {
    Logger.warn(
      `email send: best-effort Sent APPEND failed for ${user}:`,
      error,
    );
  } finally {
    await client.logout().catch(() => {
      // The connection is already gone; nothing to clean up.
    });
  }
}