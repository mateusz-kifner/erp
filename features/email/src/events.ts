// Step 6.4 stage S10 — the email live-events subscription
// (docs/step6-email-modernization-plan.md §6.2 "SSE push", §7 row
// S10). `email.events.subscribe` rides the proven step-4 SSE transport
// (splitLink + httpSubscriptionLink, sse root config with 25s ping —
// packages/trpc/src/trpc.ts): same `/api/trpc` endpoint, same-origin
// cookies as the credential, no new handshake.
//
// The structure is the chat firehose's (features/chat/src/router.ts
// events.subscribe, step 4 stage B), mapped onto email's event classes:
//
// - Events are the engine's `SyncEvent`s (§6.1 broadcast points —
//   S9's seam, mounted by the `email.sync` mutation in ./router.ts).
//   `new-mail` events carry `tracked(String(messageId), event)` so a
//   reconnecting client's `Last-Event-ID` (injected into the RAW input
//   pre-parse by the tRPC HTTP layer — stage-B report §2.0/§4) resumes
//   exactly; sync-start/progress/sync-done/sync-error ride untracked —
//   lists are eventually consistent, the same doctrine as chat §4.
// - Register with the hub BEFORE the replay query ⇒ at-least-once
//   delivery; clients dedupe by id (the chat mechanism).
// - Replay reconstructs missed `new-mail` events from `email_messages`
//   (the tracked id IS the message id — the table is the event log,
//   the chat precedent): messages of the caller's assigned credentials
//   (or the scoped credential) with id > lastEventId, ascending.
//   Replay scope = LIVE scope: only uid-bearing rows (synced mail)
//   announce new-mail, so only those replay — draft/Sent rows never
//   announced a live event and never replay one (consistency between
//   the two paths; recorded decision).
// - Authz, the chat proof pattern (stage-B report §2.3): sessionless /
//   non-employee denied by the employeeProcedure gate (FORBIDDEN,
//   before registration); an explicit `credentialId` scope is validated
//   against the caller's assignments with the feature's own rule
//   (NOT_FOUND for foreign/unknown ids — getImapAuth's existence-
//   hiding rule, mirrored below); the publish-time assignment filter in
//   ./registry.ts keeps unscoped subscribers out of credentials they
//   are not assigned to even without a scope.
//
// NO initial snapshot event: the plan assigns email no presence
// concept (§6.2 defines only the new-mail + sync classes), so the
// stream is silent until the first replay/live event — the client's
// connection state comes from the subscription status, not a frame
// (useChatEvents' isLive/isReconnecting pattern carries over).
import { tracked, TRPCError } from "@trpc/server";
import { and, asc, eq, gt, isNotNull } from "drizzle-orm";

import { getDb } from "@bluevoid/db";
import { email_messages } from "@bluevoid/email-message/schema";
import { employeeProcedure, router } from "@bluevoid/trpc";

import type { SyncEvent } from "./imap/sync";
import { createEventQueue } from "./queue";
import { emailEventHub } from "./registry";
import { email_credentials, email_credentials_to_users } from "./schema";
import { subscribeEmailEventsZodSchema } from "./validator";

/**
 * Assignment check for an explicit subscription scope — the getImapAuth
 * rule (features/email/src/router.ts): the credential must be assigned
 * to the caller AND speak imap, otherwise NOT_FOUND ("emailCredentials
 * not found" — the same message, so a probe cannot distinguish foreign
 * from unknown). Mirrored here rather than imported to keep router.ts
 * and events.ts acyclic (router mounts this sub-router).
 */
async function assertCredentialAccess(
  userId: string,
  credentialId: number,
): Promise<void> {
  const db = getDb();
  const [row] = await db
    .select({ id: email_credentials.id })
    .from(email_credentials)
    .innerJoin(
      email_credentials_to_users,
      eq(email_credentials_to_users.emailCredentialsId, email_credentials.id),
    )
    .where(
      and(
        eq(email_credentials.id, credentialId),
        eq(email_credentials_to_users.userId, userId),
        eq(email_credentials.protocol, "imap"),
      ),
    )
    .limit(1);
  if (!row) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "emailCredentials not found",
    });
  }
}

/**
 * The replay query (chat precedent: `missedMessagesFor` is exported for
 * the gated suite): every `new-mail` event the subscriber missed since
 * `afterId`, ascending, scoped to the caller's assignments (and to
 * `credentialId` when the subscription is scoped).
 *
 * Attribution note: `email_messages` carries no credential FK — the
 * credential is resolved through `client_user = email_credentials.user`
 * (the S2 scoping rule). Two credentials sharing one IMAP user string
 * would join twice per row; the `credential_id ASC` tiebreak + the JS
 * dedupe below make the attribution deterministic (lowest id wins).
 */
export async function missedNewMailFor(
  userId: string,
  afterId: number,
  credentialId?: number,
): Promise<SyncEvent[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: email_messages.id,
      mailbox: email_messages.mailbox,
      messageUid: email_messages.messageUid,
      credentialId: email_credentials.id,
    })
    .from(email_messages)
    .innerJoin(
      email_credentials,
      eq(email_credentials.user, email_messages.clientUser),
    )
    .innerJoin(
      email_credentials_to_users,
      eq(email_credentials_to_users.emailCredentialsId, email_credentials.id),
    )
    .where(
      and(
        eq(email_credentials_to_users.userId, userId),
        gt(email_messages.id, afterId),
        // Replay scope = live scope (recorded decision): only synced,
        // uid-bearing rows ever announce new-mail live, so only those
        // replay. Drafts/Sent rows stay out of both paths.
        isNotNull(email_messages.messageUid),
        ...(credentialId !== undefined
          ? [eq(email_credentials.id, credentialId)]
          : []),
      ),
    )
    .orderBy(asc(email_messages.id), asc(email_credentials.id));

  // Dedupe by message id (the shared-user-string edge above): first
  // occurrence wins — the ordering above makes "first" deterministic.
  const seen = new Set<number>();
  const events: SyncEvent[] = [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    events.push({
      type: "new-mail",
      credentialId: row.credentialId,
      // Synced rows always carry the mailbox (the transfer writes it);
      // the fallback keeps the event's `string` contract honest.
      mailbox: row.mailbox ?? "",
      messageId: row.id,
      // Guaranteed non-null by the isNotNull filter above — the
      // fallback is unreachable, typed honesty only.
      uid: row.messageUid ?? 0,
    });
  }
  return events;
}

export const emailEventsRouter = router({
  /**
   * The per-connection email firehose (§6.2): replays missed `new-mail`
   * events when the client sends a `Last-Event-ID` (injected as
   * `input.lastEventId` by the tRPC HTTP layer), then streams the
   * engine's events live until the request signal aborts. New-mail
   * events carry SSE ids via `tracked()`; sync progress/status events
   * ride untracked.
   *
   * Lifecycle (the chat §4 pattern): one EventSource GET per mounted
   * subscription; on client disconnect the request signal aborts, the
   * queue closes and the `finally` unregisters from the hub.
   */
  subscribe: employeeProcedure
    .input(subscribeEmailEventsZodSchema)
    .subscription(async function* ({ input, ctx, signal }) {
      const userId = ctx.session.user.id;

      // Already-disconnected before the first pull: nothing to
      // register (an aborted signal never fires its listener again).
      if (signal?.aborted) return;

      // Scoped input: validate the assignment BEFORE registering, so a
      // denial happens before any stream exists (the chat proof
      // pattern — denial precedes registration).
      if (input.credentialId !== undefined) {
        await assertCredentialAccess(userId, input.credentialId);
      }

      // Register BEFORE the replay query so events published during
      // the replay are queued, not lost: at-least-once, clients
      // dedupe by id (the chat mechanism).
      const queue = createEventQueue<SyncEvent>();
      const unregister = emailEventHub.register(
        userId,
        input.credentialId,
        (event) => queue.push(event),
      );
      const onAbort = () => queue.close();
      signal?.addEventListener("abort", onAbort, { once: true });

      // Wire format (§6.2): new-mail events carry an SSE id (`tracked`)
      // so Last-Event-ID resume works; the sync events ride untracked —
      // the SSE producer restores the client's last id around them.
      const toWire = (event: SyncEvent) =>
        event.type === "new-mail"
          ? tracked(String(event.messageId), event)
          : event;

      try {
        // 1. Resume: replay missed new-mail since lastEventId.
        const lastEventId = input.lastEventId;
        if (lastEventId !== undefined) {
          // Non-numeric ids simply skip the replay (the stream is
          // still valid); the guard doubles as injection sanity
          // (chat precedent).
          const lastMessageId = Number.parseInt(lastEventId, 10);
          if (Number.isSafeInteger(lastMessageId) && lastMessageId > 0) {
            const missed = await missedNewMailFor(
              userId,
              lastMessageId,
              input.credentialId,
            );
            for (const event of missed) {
              yield toWire(event);
            }
          }
        }

        // 2. Live until the client goes away.
        for await (const event of queue) {
          yield toWire(event);
        }
      } finally {
        signal?.removeEventListener("abort", onAbort);
        queue.close();
        unregister();
      }
    }),
});