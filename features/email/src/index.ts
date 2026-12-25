// @bluevoid/email — IMAP email credentials and their user assignments.
//
// Owns the email_credentials / email_credentials_to_users tables (ported
// from the legacy app's Drizzle schema) plus the tRPC router, credential
// service/validators and the IMAP sync pipeline (imapflow + mailparser)
// ported in step 2 stage D from src/server/api/email/*.
//
// NOTE: everything except ./schema and the validator TYPES is
// server-only (imapflow/mailparser/sharp/clamscan must not reach the
// browser). Client code must use `import type` for the types or the
// "./validator"-style subpaths below.
export * from "./schema";
export * from "./validator";
export * from "./serializer";
export { emailRouter } from "./router";
export { default as emailCredentialService } from "./service";
export { default as IMAPService } from "./imap";
// Step 6.4 S6: the XOAUTH2 access-token provider seam for the SMTP send
// transport (§5.3 step 3 consumer side, ./smtp.ts). Stage S11 registers
// the decrypting provider over `email_oauth_tokens` here (or from its
// own oauth module — both live in this package); with none registered,
// oauth2 credentials fail send with a clear PRECONDITION_FAILED instead
// of silently falling back to the empty password column.
export {
  registerSmtpAccessTokenProvider,
  type SmtpAccessTokenProvider,
} from "./smtp";
// Step 6.4 S11: the Google OAuth backend (§5) — the token store
// (getAccessToken is the production access-provider implementation the
// apps/web root router registers into the S6 seam above, gated on the
// full wiring) plus the pure protocol/route helpers the
// /api/email/google/{start,callback} route shells consume. The
// envelope crypto (./oauth/crypto.ts), the token-endpoint functions and
// the status resolver are deliberately NOT exported: the encrypted-at-
// rest detail and the exchange internals stay inside the package.
export {
  getAccessToken,
  completeGoogleConnect,
  type GoogleConnectResult,
  type GoogleConnectFailureReason,
} from "./oauth/store";
export {
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_STATE_TTL_SECONDS,
  GOOGLE_OAUTH_SETTINGS_PATH,
  isGoogleOAuthEnabled,
  buildGoogleConsentUrl,
  generateOAuthState,
  classifyGoogleCallbackError,
  stateCookieHeader,
  parseCookieValue,
} from "./oauth/google";
// Step 6.4 S10: the live-events surface — the SSE fan-out registry +
// push queue (server-side; the chat stage-B/C export pattern). The
// client hook (apps/web useEmailEvents) consumes the SyncEvent TYPE via
// `import type` — erased at build, so the server-only root export stays
// server-only in the bundle.
export {
  emailEventHub,
  createEmailEventHub,
  type EmailEventHub,
  type EmailEventHubDeps,
  type EmailEventRegistration,
} from "./registry";
export { createEventQueue, type EventQueue } from "./queue";
export type { SyncEvent } from "./imap/sync";
// Step 6.4 S3: the best-effort IMAP STORE/MOVE implementation the
// email-message flag mutations invoke through the serverOps seam
// (registered once from the root router aggregation).
export {
  registerEmailMessageImapServerOps,
  createEmailMessageServerOps,
} from "./server-ops";