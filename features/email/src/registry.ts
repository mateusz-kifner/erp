// In-process email fan-out registry (step 6.4 stage S10) —
// docs/step6-email-modernization-plan.md §6.2 (SSE push), §7 row S10
// ("fan-out registry in features/email (chat pattern)"). The chat
// registry (features/chat/src/registry.ts, step 4 stage B) is the
// structural precedent: same-process topology (the sync engine's
// onEvent seam and the SSE subscription streams live in one server
// process, so fan-out needs no IPC), plain domain events with the
// `tracked()` SSE envelope applied at the subscription boundary only
// (./events.ts), fresh recipient lookups at PUBLISH time, and
// best-effort delivery that is logged, never thrown.
//
// Recorded decisions (differences from the chat hub, each with its
// reason):
// - The event class IS the engine's `SyncEvent` (./imap/sync.ts): the
//   plan's §6.1 broadcast points (sync-start/progress/new-mail/sync-
//   done/sync-error) are exactly the §6.2 wire events — S9's docblock
//   says "S10 maps these onto the SSE subscription". No parallel type
//   to keep in sync.
// - Recipients are resolved per CREDENTIAL, not per conversation: a
//   fresh `email_credentials_to_users` read at publish time (the chat
//   decision — assignment changes must reach subscribers who connected
//   before being assigned). Fast path unchanged: with zero live
//   subscribers no DB query runs at all, so syncs cost nothing while
//   no email page is open.
// - A registration carries the subscription's optional credentialId
//   SCOPE (§6.2 input `{ credentialId? }`): scoped registrations only
//   ever see their credential's events; UNscoped registrations still
//   pass the publish-time assignment check — a subscriber never
//   receives a credential they are not assigned to, even without a
//   scope (the firehose filter, the chat §5.3 analogue).
// - Publishes are SERIALIZED through a promise tail: the engine emits
//   synchronously in run order (new-mail per message, then progress,
//   then sync-done), and the async assignment lookup must not
//   reorder that delivery — chat published once per mutation and never
//   needed this; a sync run fans out a burst.
// - NO presence: the plan assigns email no presence concept (§6.2
//   defines only the new-mail + sync event classes), so the hub has no
//   online/offline transitions and no snapshot.
// - `subscriberCount()` exists for the gated test harness's
//   determinism: chat's harness awaited the presence snapshot as an
//   in-band "registered" signal; email's first event is a domain
//   event, so tests poll this instead of racing the registration.
import { eq } from "drizzle-orm";

import { getDb } from "@bluevoid/db";

import type { SyncEvent } from "./imap/sync";
import { email_credentials_to_users } from "./schema";

/**
 * The registry's external dependencies — the DB read injected so the
 * hub logic is unit-testable without a database (the chat hub's
 * `ChatEventHubDeps` pattern). The production singleton wires it to a
 * `getDb()` read of `email_credentials_to_users`.
 */
export type EmailEventHubDeps = {
  /** Every user id assigned to a credential (fresh, at publish time). */
  employeesOfCredential: (credentialId: number) => Promise<string[]>;
};

/** One live registration: a subscription's scope + its push function. */
export type EmailEventRegistration = {
  /** The subscription's credentialId scope; undefined = all assigned. */
  credentialId: number | undefined;
  push: (event: SyncEvent) => void;
};

export type EmailEventHub = {
  /**
   * Register a live subscription's push function for `userId`, scoped
   * to `credentialId` when given (undefined = every credential the
   * caller is assigned to). Returns the unregister function
   * (idempotent).
   */
  register: (
    userId: string,
    credentialId: number | undefined,
    push: (event: SyncEvent) => void,
  ) => () => void;
  /**
   * Fan an engine event out to every live subscriber assigned to
   * `event.credentialId` whose scope matches. Serialized (emit order
   * preserved), best-effort (failures logged, never thrown — the sync
   * run has already committed the message).
   */
  publish: (event: SyncEvent) => Promise<void>;
  /** Live registrations across all users (test-harness determinism). */
  subscriberCount: () => number;
};

export function createEmailEventHub(deps: EmailEventHubDeps): EmailEventHub {
  /** userId → that user's live registrations (one per mounted page). */
  const subscribers = new Map<string, Set<EmailEventRegistration>>();

  /** Serialized delivery tail — preserves publish order across runs. */
  let tail: Promise<void> = Promise.resolve();

  const register: EmailEventHub["register"] = (userId, credentialId, push) => {
    let registrations = subscribers.get(userId);
    if (!registrations) {
      registrations = new Set();
      subscribers.set(userId, registrations);
    }
    const registration: EmailEventRegistration = { credentialId, push };
    registrations.add(registration);

    let unregistered = false;
    return () => {
      if (unregistered) return;
      unregistered = true;
      const current = subscribers.get(userId);
      if (!current) return;
      current.delete(registration);
      if (current.size === 0) {
        subscribers.delete(userId);
      }
    };
  };

  /**
   * One delivery pass (inside the serialized tail): fresh assignment
   * lookup, then scope-filtered push. Best-effort — a failed lookup
   * drops the event (logged); the next event still flows.
   */
  const deliver = async (event: SyncEvent): Promise<void> => {
    // Fast path: nobody is listening ⇒ no DB read (chat precedent —
    // syncs while no email page is mounted cost nothing).
    if (subscribers.size === 0) return;
    try {
      const employees = await deps.employeesOfCredential(event.credentialId);
      const assigned = new Set(employees);
      // Copy the map: an unregister during delivery must not disturb
      // this fan-out (chat precedent).
      for (const [userId, registrations] of [...subscribers]) {
        // The publish-time assignment check: assignment revoked (or
        // never held) since the subscription started ⇒ nothing flows.
        if (!assigned.has(userId)) continue;
        for (const registration of [...registrations]) {
          // The scope filter: a registration scoped to another
          // credential never sees this event.
          if (
            registration.credentialId !== undefined &&
            registration.credentialId !== event.credentialId
          ) {
            continue;
          }
          registration.push(event);
        }
      }
    } catch (error) {
      console.error(
        `[EmailHub]: fan-out failed for credential ${event.credentialId}`,
        error,
      );
    }
  };

  const publish = (event: SyncEvent): Promise<void> => {
    // Chain onto the tail: emits are synchronous in run order, and
    // the async lookup must not reorder delivery (recorded decision).
    tail = tail.then(() => deliver(event));
    return tail;
  };

  return {
    register,
    publish,
    subscriberCount: () => {
      let count = 0;
      for (const registrations of subscribers.values()) {
        count += registrations.size;
      }
      return count;
    },
  };
}

/**
 * The production singleton — one per process (the sync engine's
 * onEvent seam and the SSE subscription streams live in the same
 * TanStack Start server process; the chat §4 topology argument). The
 * dep is the assignment read this package owns; the hub logic itself
 * is the factory above, unit-tested against fakes (registry.test.ts).
 */
export const emailEventHub = createEmailEventHub({
  employeesOfCredential: async (credentialId) => {
    const db = getDb();
    const rows = await db
      .select({ userId: email_credentials_to_users.userId })
      .from(email_credentials_to_users)
      .where(
        eq(email_credentials_to_users.emailCredentialsId, credentialId),
      );
    return rows.map((row) => row.userId);
  },
});