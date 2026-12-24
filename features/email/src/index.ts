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
// Step 6.4 S3: the best-effort IMAP STORE/MOVE implementation the
// email-message flag mutations invoke through the serverOps seam
// (registered once from the root router aggregation).
export {
  registerEmailMessageImapServerOps,
  createEmailMessageServerOps,
} from "./server-ops";