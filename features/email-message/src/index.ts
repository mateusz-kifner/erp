// @bluevoid/email-message — fetched email messages and their attachments.
//
// Owns the email_messages / email_messages_to_files tables (ported from the
// legacy app's Drizzle schema). This stage ports the validator the ORDER
// domain needs (orders_to_email_messages relations); the IMAP fetch
// pipeline and router land in the email-domain stage.
export * from "./schema";
export * from "./validator";