// Step 6.4 stage S3 (docs/step6-email-modernization-plan.md §9 row S3):
// the @bluevoid/email side of the serverOps seam — the ImapFlow
// implementation of the best-effort STORE/MOVE ops that the
// email-message flag mutations (setSeen/setStarred/bulkAction) invoke.
//
// Step 6.4 stage S4 (§7 row S4) extends the delegate with the folder
// lifecycle: `moveMessages` now runs the provision-then-MOVE composite
// (./imap/move.ts — best-effort RFC 6154 special-use CREATE when the
// destination is a DB-side system folder), and the new `deleteMessages`
// op carries the permanent-delete purge (UID DELETE + EXPUNGE,
// uid_validity-guarded).
//
// DEPENDENCY INVERSION (recorded decision): the workspace dependency
// runs @bluevoid/email → @bluevoid/email-message (transfer.ts imports
// the message schema), so the message feature can never import this one
// back. The seam lives in @bluevoid/email-message/serverOps: this
// module registers the implementation, and the ROOT ROUTER aggregation
// (apps/web/src/server/router.ts) calls registerEmailMessageImapServerOps()
// once at startup. Offline/test contexts never register — mutations
// then run DB-only, which IS the best-effort contract.
//
// Lifecycle per invocation (matches the per-call pattern of the legacy
// pipeline — every IMAPService function connects/logouts its own
// client): group the targets by their IMAP account user, resolve the
// credential (the service already scoped `clientUser` through the
// assignment join — S2's rule; this lookup only needs host/port/auth),
// connect, run the wire ops (./imap/flags.ts — uid_validity-guarded,
// never throws), logout. A failure on one account never affects
// another; everything is logged.
import { getDb } from "@bluevoid/db";
import { and, eq } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import Logger from "js-logger";
import {
  registerEmailMessageServerOps,
  type EmailFlagChanges,
  type EmailMessageServerOps,
  type EmailServerOpTarget,
} from "@bluevoid/email-message/serverOps";
import { email_credentials } from "./schema";
import {
  SERVER_OP_TIMEOUT_MS,
  storeFlagsOnTargets,
} from "./imap/flags";
import { deleteMessagesOnTargets, moveMessagesToFolder } from "./imap/move";

/**
 * Runs `work` on a connected client for one IMAP account user. Never
 * throws (best-effort): a missing credential or a connection failure is
 * logged and the batch is dropped — the DB mutation already committed.
 */
async function runForAccountUser(
  clientUser: string,
  work: (client: ImapFlow) => Promise<unknown>,
): Promise<void> {
  const db = getDb();
  const [credential] = await db
    .select()
    .from(email_credentials)
    .where(
      and(
        eq(email_credentials.user, clientUser),
        // Same protocol check getImapAuth (router.ts) applies: only
        // IMAP credentials can carry STORE/MOVE.
        eq(email_credentials.protocol, "imap"),
      ),
    )
    .limit(1);
  if (!credential) {
    Logger.warn(
      `email server-ops: no IMAP credential for account user ${clientUser} — server op dropped`,
    );
    return;
  }

  const client = new ImapFlow({
    host: credential.host ?? "",
    port: credential.port ?? 993,
    auth: {
      user: credential.user ?? "",
      pass: credential.password ?? "",
    },
    secure: credential.secure ?? true,
    logger: Logger,
    // Best-effort session bounds (plan §9 row S3): a black-holed server
    // may only stretch the mutation response this long.
    connectionTimeout: SERVER_OP_TIMEOUT_MS,
    greetingTimeout: SERVER_OP_TIMEOUT_MS,
    socketTimeout: SERVER_OP_TIMEOUT_MS,
  });

  try {
    await client.connect();
    await work(client);
  } catch (error) {
    Logger.warn(
      `email server-ops: best-effort op failed for ${clientUser}:`,
      error,
    );
  } finally {
    await client.logout().catch(() => {
      // The connection is already gone; nothing to clean up.
    });
  }
}

/**
 * The registered ops. Targets arrive pre-filtered by the service (only
 * uid-bearing rows with a stored validity); here they are grouped by
 * account user so one credential/connection serves one batch.
 */
export function createEmailMessageServerOps(): EmailMessageServerOps {
  const byAccountUser = (targets: EmailServerOpTarget[]) => {
    const grouped = new Map<string, EmailServerOpTarget[]>();
    for (const target of targets) {
      const list = grouped.get(target.clientUser);
      if (list) list.push(target);
      else grouped.set(target.clientUser, [target]);
    }
    return grouped;
  };

  return {
    async storeFlags(
      targets: EmailServerOpTarget[],
      changes: EmailFlagChanges,
    ): Promise<void> {
      for (const [clientUser, userTargets] of byAccountUser(targets)) {
        await runForAccountUser(clientUser, (client) =>
          storeFlagsOnTargets(client, userTargets, changes),
        );
      }
    },
    async moveMessages(
      targets: EmailServerOpTarget[],
      destination: string,
    ): Promise<void> {
      for (const [clientUser, userTargets] of byAccountUser(targets)) {
        await runForAccountUser(clientUser, (client) =>
          // S4: provision-then-MOVE — special-use destination folders
          // (Trash/Archive/Drafts/Sent) are created best-effort when
          // the server does not have them yet (./imap/move.ts).
          moveMessagesToFolder(client, userTargets, destination),
        );
      }
    },
    async deleteMessages(targets: EmailServerOpTarget[]): Promise<void> {
      for (const [clientUser, userTargets] of byAccountUser(targets)) {
        await runForAccountUser(clientUser, (client) =>
          deleteMessagesOnTargets(client, userTargets),
        );
      }
    },
  };
}

/**
 * Mount the IMAP server-ops implementation into the email-message flag
 * mutations and folder lifecycle (S2–S4). Called once from the root
 * router aggregation (apps/web/src/server/router.ts); idempotent
 * (replaces any previous registration).
 */
export function registerEmailMessageImapServerOps(): void {
  registerEmailMessageServerOps(createEmailMessageServerOps());
}