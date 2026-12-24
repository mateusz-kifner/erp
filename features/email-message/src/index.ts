// @bluevoid/email-message — fetched email messages and their attachments.
//
// Owns the email_messages / email_messages_to_files tables (ported from
// the legacy app's Drizzle schema) plus the tRPC router and service
// ported in step 2 stage D from src/server/api/email-message/*. The
// validator (with the drizzle-zod 0.8 overrides the ORDER domain needs)
// landed in stage A.
export * from "./schema";
export * from "./validator";
export * from "./serverOps";
export { emailMessageRouter } from "./router";
export { default as emailMessageService } from "./service";