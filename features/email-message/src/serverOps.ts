// Step 6.4 stage S3 (docs/step6-email-modernization-plan.md §9 row S3):
// the best-effort IMAP server-op seam for the flag mutations — extended
// by stage S4 (§7 row S4) with `deleteMessages` (the permanent-delete
// purge) and the S4 contract note on `moveMessages` (the delegate
// provisions special-use destination folders best-effort).
//
// WHY A DELEGATE (recorded decision): the plan places the wire ops in
// `features/email/src/imap/flags.ts` and the procedures
// (`setSeen`/`setStarred`/`bulkAction`) on THIS package's router — but
// the workspace dependency runs @bluevoid/email → @bluevoid/email-message
// (transfer.ts imports this package's schema), so this package can never
// import the email feature back (cycle). The seam inverts the dependency:
// this package exposes the injection point (this module), the email
// feature registers its ImapFlow implementation
// (`@bluevoid/email` → `registerEmailMessageImapServerOps`, called once
// from the root router aggregation in apps/web/src/server/router.ts),
// and the service calls the registered ops AFTER the DB mutation
// committed. Offline/test contexts simply never register — mutations
// then run DB-only, which is exactly the best-effort contract.
//
// SEMANTICS (plan §3.2, §8 risk 4): the DB is the source of truth for UI
// state; the server ops are best-effort — a missing/unregistered delegate,
// an unreachable server or a stale uid_validity must never fail the
// mutation. Callers wrap the invocation in try/catch and log.
//
// TARGETS: only rows that can actually address a server message are
// collected by the service — a non-null `clientUser` (the IMAP account
// user, resolved to a credential by the delegate), `mailbox` (the SOURCE
// folder), `messageUid` and the stored `uidValidity` (the staleness
// guard, plan §3.1: a UID must never act on a recreated mailbox).
// Rows without any of those (DB-side Sent/Drafts rows) stay DB-only.

/** One message's server-side addressing, as collected by the service. */
export interface EmailServerOpTarget {
  /** `email_messages.client_user` — the IMAP account user. */
  clientUser: string;
  /** The folder the message currently lives in (the MOVE source). */
  mailbox: string;
  /** `email_messages.message_uid` — the IMAP UID. */
  uid: number;
  /**
   * `email_messages.uid_validity` — the UIDVALIDITY captured at sync
   * time. The delegate compares it against the mailbox's CURRENT
   * validity before issuing anything (staleness guard).
   */
  uidValidity: number;
}

/** Flag changes for `storeFlags` (undefined = leave untouched). */
export interface EmailFlagChanges {
  seen?: boolean;
  starred?: boolean;
}

/**
 * The injected best-effort server ops. All are fire-and-log: the
 * registration is expected to swallow (and log) every failure so the
 * calling mutation never sees it.
 */
export interface EmailMessageServerOps {
  /** IMAP STORE `\Seen` and/or `\Flagged` over the targets. */
  storeFlags?(
    targets: EmailServerOpTarget[],
    changes: EmailFlagChanges,
  ): Promise<void>;
  /**
   * IMAP MOVE over the targets into `destination` (the new folder).
   * Step 6.4 S4 (plan §7 row S4): the delegate is responsible for
   * provisioning the destination when it corresponds to a DB-side
   * system folder (best-effort RFC 6154 special-use CREATE); the seam
   * contract itself is unchanged (targets + destination).
   */
  moveMessages?(
    targets: EmailServerOpTarget[],
    destination: string,
  ): Promise<void>;
  /**
   * Step 6.4 S4: IMAP DELETE + EXPUNGE — the permanent-delete purge
   * (plan §3.2) over the targets. Each target's `mailbox` is the folder
   * the message lives in (the service collects targets BEFORE the DB
   * rows are deleted), uid_validity-guarded like every wire op.
   */
  deleteMessages?(targets: EmailServerOpTarget[]): Promise<void>;
}

let registered: EmailMessageServerOps | null = null;

/**
 * Register (or, with `null`, unregister) the server-ops implementation.
 * Idempotent — re-registration simply replaces the previous one. The
 * root router calls this once at startup; tests may register spies.
 */
export function registerEmailMessageServerOps(
  ops: EmailMessageServerOps | null,
): void {
  registered = ops;
}

/** The currently registered ops, or null when none is registered. */
export function getEmailMessageServerOps(): EmailMessageServerOps | null {
  return registered;
}