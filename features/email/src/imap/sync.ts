// Step 6.4 stage S9 (docs/step6-email-modernization-plan.md §6.1, §7 row
// S9): the sync engine — `syncMailbox`. The database is the client's
// store (§0); this is what PULLS IMAP into it:
//
//   1. upsert the `email_sync_states` row → status='syncing';
//   2. read STATUS (exists, uidNext, uidValidity); a uidValidity that
//      differs from the stored one resets lastUid=0 and resyncs
//      everything idempotently (transfer's guard + the unique partial
//      index make re-inserts no-ops — plan §3.1/§6.1 step 2);
//   3. `SEARCH UID <lastUid+1>:*` → new uids; per chunk: fetch the
//      message's FLAGS (\Seen) and reuse `transferEmailToDbByUId` for
//      body/attachments/thread columns (idempotent, ClamAV-gated — the
//      S8 handoff rule: reuse, never rebuild);
//   4. update lastUid/status='idle'/lastSyncedAt/uidValidity;
//   5. any error → status='error' + lastError, with lastUid advanced
//      only to the highest SUCCESSFULLY transferred uid — the next run
//      retries from there (a mid-sync failure leaves coherent,
//      retryable state; already-transferred messages are no-ops).
//
// Concurrency (plan §6.1): an in-process per-(credential, mailbox)
// promise mutex — double-clicks/two tabs cannot interleave; a second
// caller JOINS the running promise (its client is never connected —
// ImapFlow opens no socket until connect() — so dropping it is inert).
//
// Events: §6.1's broadcast points (sync-start/progress/new-mail/
// sync-done/sync-error) flow through the optional `onEvent` seam. S9
// ships the engine only; S10 (live events) mounts the SSE fan-out
// registry there (plan §7 row S10). A listener that throws is logged
// and dropped — a broken sync indicator must never fail a sync.
//
// Wire notes (verified against the installed imapflow 1.0.164):
// - `client.status(path, {...})` issues `STATUS <path> (MESSAGES
//   UIDNEXT UIDVALIDITY)` WITHOUT selecting (state AUTHENTICATED
//   suffices — lib/commands/status.js) and parses the untagged STATUS
//   map; a mailbox that does not exist throws a NotFound error (the
//   command's own LIST probe came back empty).
// - `client.search({ uid: "N:*" })` compiles to `SEARCH UID N:*` —
//   the RFC 3501 UID-range form; results are UIDs, sorted ascending.
//   (The alternative `{...}, { uid: true }` form would issue `UID
//   SEARCH UID N:*` — not valid; the options.uid flag is for flag
//   queries, not sequence ranges. Recorded.)
// - NO raw `exec` anywhere in this module — the S4 reader-stall
//   obligation applies to raw exec callers only; every command used
//   here is a public imapflow API that performs the response.next()
//   handshake internally (status.js:38-80, search.js, fetch.js).
//
// Fail-fast per message (recorded decision): one unreadable message
// fails the run into the error state rather than silently skipping it
// — skipping would advance lastUid past a message the DB never got,
// and the plan gives no skip-and-continue semantics. The cursor rule
// above makes the failure retryable, which is the safer half.
import { getDb } from "@bluevoid/db";
import { email_messages } from "@bluevoid/email-message/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { ImapFlow, MailboxObject, StatusObject } from "imapflow";
import Logger from "js-logger";
import { email_credentials, emailSyncStates } from "../schema";
import { fetchMessageSeenFlag, transferEmailToDbByUId } from "./transfer";

/**
 * Messages per progress chunk (best judgment — the plan specifies none,
 * only "chunked, progress broadcast per chunk"). The transfer itself is
 * sequential over the single connection (imapflow does not multiplex
 * downloads safely); the chunk bounds the granularity of progress
 * events and of the existence pre-check (one IN-query per chunk).
 */
export const SYNC_CHUNK_SIZE = 25;

/**
 * Connect-phase bound for a sync session (best judgment — the plan
 * specifies none): a server that cannot complete the handshake inside
 * this window is dead for sync purposes; the state lands in 'error'
 * instead of hanging the mutation. Deliberately NO socket timeout — a
 * slow-but-alive large transfer must not be killed mid-download (the
 * legacy per-call procedures carry no timeouts at all; sync is no
 * worse than its base).
 */
export const SYNC_CONNECT_TIMEOUT_MS = 15_000;

/** The STATUS read the engine needs (plan §6.1 step 2). */
export interface MailboxStatusInfo {
  exists: number;
  uidNext: number;
  uidValidity: number | null;
}

/**
 * The engine's live-progress events (plan §6.1 steps 1/3/4/5, §6.2).
 * S10 maps these onto the SSE subscription; nothing consumes them in
 * S9 beyond tests.
 */
export type SyncEvent =
  | { type: "sync-start"; credentialId: number; mailbox: string }
  | {
      type: "progress";
      credentialId: number;
      mailbox: string;
      processed: number;
      total: number;
    }
  | {
      type: "new-mail";
      credentialId: number;
      mailbox: string;
      messageId: number;
      uid: number;
    }
  | {
      type: "sync-done";
      credentialId: number;
      mailbox: string;
      lastUid: number;
      newMessages: number;
      processed: number;
      lastSyncedAt: Date;
    }
  | {
      type: "sync-error";
      credentialId: number;
      mailbox: string;
      error: string;
      lastUid: number;
    };

export interface SyncMailboxOptions {
  /**
   * Live-progress seam — see the module docblock (S10 mounts the fan-out
   * registry here). Wrapped per emit: a throwing listener is logged and
   * dropped.
   */
  onEvent?: (event: SyncEvent) => void;
}

/**
 * The mutation's return shape (and the engine's report): the final
 * `email_sync_states` content plus this run's counts. Operational
 * failures do NOT throw — they land in the error state (status='error',
 * lastError) and come back here with ok=false, so the UI can render its
 * retry card (§4.5/§6.2: demo mode has no IMAP server and sync "fails
 * into the error state gracefully").
 */
export interface SyncMailboxOutcome {
  ok: boolean;
  status: "idle" | "error";
  credentialId: number;
  mailbox: string;
  /** The stored high-water mark AFTER the run (retryable cursor on error). */
  lastUid: number;
  /** The stored UIDVALIDITY after the run (unchanged on the error path). */
  uidValidity: number | null;
  /** Uids the UID-range search returned this run. */
  candidates: number;
  /** Messages processed (inserted or already-present no-ops). */
  processed: number;
  /** Messages actually INSERTED this run (re-runs count 0). */
  newMessages: number;
  lastSyncedAt: Date | null;
  error: string | null;
}

/**
 * STATUS over one mailbox WITHOUT selecting it (plan §6.1 step 2).
 * Throws when the mailbox does not exist (imapflow's own NotFound) or
 * the server will not answer — the engine turns both into the error
 * state.
 */
export async function readMailboxStatus(
  client: ImapFlow,
  mailbox: string,
): Promise<MailboxStatusInfo> {
  // The declaration says StatusObject; the dist returns false when the
  // server will not answer (lib/commands/status.js) — typed as the
  // runtime union honestly.
  const status = (await client.status(mailbox, {
    messages: true,
    uidNext: true,
    uidValidity: true,
  })) as StatusObject | false | undefined;
  if (!status) {
    throw new Error(`STATUS failed for mailbox ${mailbox}`);
  }
  return {
    exists: typeof status.messages === "number" ? status.messages : 0,
    uidNext: typeof status.uidNext === "number" ? status.uidNext : 0,
    uidValidity:
      typeof status.uidValidity === "bigint" ||
      typeof status.uidValidity === "number"
        ? Number(status.uidValidity)
        : null,
  };
}

/**
 * The UID-range search (plan §6.1 step 3): opens `mailbox` and asks for
 * every uid ≥ `fromUid` (`SEARCH UID <fromUid>:*`), ascending. Throws
 * when the mailbox cannot be opened or the search fails — an empty
 * result (no new mail) is NOT an error.
 */
export async function searchUidRange(
  client: ImapFlow,
  mailbox: string,
  fromUid: number,
): Promise<number[]> {
  // Same declaration-vs-runtime story as status(): mailboxOpen can
  // come back false (no such mailbox / not authenticated).
  const opened = (await client.mailboxOpen(mailbox)) as
    | MailboxObject
    | false
    | undefined;
  if (!opened) {
    throw new Error(`Could not open mailbox ${mailbox} for UID SEARCH`);
  }
  const uids = (await client.search({ uid: `${fromUid}:*` })) as
    | number[]
    | false
    | undefined;
  if (!Array.isArray(uids)) {
    throw new Error(
      `UID SEARCH failed for mailbox ${mailbox} from uid ${fromUid}`,
    );
  }
  return uids;
}

/**
 * In-process per-(credential, mailbox) mutex (plan §6.1: "a second
 * caller joins the running promise"). Key separator mirrors the S4
 * group-key escape (NUL — never a legal character in a folder path or
 * an id).
 */
const runningSyncs = new Map<string, Promise<SyncMailboxOutcome>>();

/**
 * Sync one mailbox of one credential into the database store.
 *
 * `client` arrives UNCONNECTED (the router's `createImapClient` shape);
 * the engine connects once, runs the whole sync over that connection
 * (transfer rides `externalConnection`), and logs out in its finally.
 * A joining caller's client is never touched (inert — no socket).
 */
export async function syncMailbox(
  client: ImapFlow,
  credentialId: number,
  mailbox: string,
  options: SyncMailboxOptions = {},
): Promise<SyncMailboxOutcome> {
  const key = `${credentialId}\u0000${mailbox}`;
  const running = runningSyncs.get(key);
  if (running) return running;
  const run = runSyncMailbox(client, credentialId, mailbox, options).finally(
    () => {
      runningSyncs.delete(key);
    },
  );
  runningSyncs.set(key, run);
  return run;
}

async function runSyncMailbox(
  client: ImapFlow,
  credentialId: number,
  mailbox: string,
  options: SyncMailboxOptions,
): Promise<SyncMailboxOutcome> {
  const db = getDb();
  const emit = (event: SyncEvent) => {
    try {
      options.onEvent?.(event);
    } catch (error) {
      Logger.warn("email sync: event listener failed:", error);
    }
  };

  // The credential's IMAP user is the `client_user` the transferred
  // rows carry (transfer derives it from the client's auth — the same
  // value; resolved here for the existence pre-check).
  const [credential] = await db
    .select()
    .from(email_credentials)
    .where(eq(email_credentials.id, credentialId))
    .limit(1);
  if (!credential) {
    // Programmer error, not an operational one: the router scopes
    // credentialId through the user's assignments (getImapAuth) before
    // the engine ever sees it, and the state upsert's FK would reject
    // it anyway. Throw — no state was written.
    throw new Error(`email sync: credential ${credentialId} not found`);
  }
  const clientUser = credential.user ?? "";

  // 1. state → 'syncing' (plan §6.1 step 1). lastError is left as-is
  //    here and cleared only on success (a stale error stays visible
  //    while a retry runs; a successful run erases it).
  const [state] = await db
    .insert(emailSyncStates)
    .values({ emailCredentialsId: credentialId, mailbox, status: "syncing" })
    .onConflictDoUpdate({
      target: [emailSyncStates.emailCredentialsId, emailSyncStates.mailbox],
      set: { status: "syncing" },
    })
    .returning();
  if (!state) {
    // The upsert's RETURNING always yields the row (insert or conflict
    // update); a missing one means a broken DB contract.
    throw new Error(
      `email sync: state upsert returned no row for ${mailbox}`,
    );
  }

  emit({ type: "sync-start", credentialId, mailbox });

  // Retryable cursor: the stored high-water mark, or 0 after a validity
  // reset (the new uid space starts fresh — recorded below).
  let cursor = state.lastUid;
  let currentValidity: number | null = null;
  let candidates = 0;
  let processed = 0;
  let newMessages = 0;

  try {
    await client.connect();

    // 2. STATUS (plan §6.1 step 2).
    const status = await readMailboxStatus(client, mailbox);
    currentValidity = status.uidValidity;
    if (
      state.uidValidity !== null &&
      currentValidity !== null &&
      state.uidValidity !== currentValidity
    ) {
      // The mailbox was recreated: the stored uids mean something else
      // now. Reset the cursor and resync everything — transfer's
      // (client_user, mailbox, message_uid) guard makes re-inserts
      // no-ops, and the unique partial index closes the race (§3.1).
      // The OLD rows keep their old uidValidity on purpose: S3+'s
      // server-op guard must keep refusing them (fail-safe).
      cursor = 0;
      Logger.info(
        `email sync: UIDVALIDITY changed for ${mailbox} (credential ${credentialId}): ${state.uidValidity} -> ${currentValidity} — resyncing from uid 1`,
      );
    }
    // A stored validity of NULL (never synced / unreported by the
    // server) is NOT treated as a change: there is no evidence of a new
    // generation, and resetting on every unreported read would force a
    // full resync each run. Rows simply stay DB-only (guard fails
    // safe — S3). Recorded decision.

    // 3. UID-range search + chunked transfer (plan §6.1 step 3).
    const uids = await searchUidRange(client, mailbox, cursor + 1);
    candidates = uids.length;

    for (let i = 0; i < uids.length; i += SYNC_CHUNK_SIZE) {
      const chunk = uids.slice(i, i + SYNC_CHUNK_SIZE);
      // Which of these uids does the store already hold? (One IN-query
      // per chunk; the transfer guard remains the authority — this only
      // distinguishes "inserted" from "no-op" for the counts + new-mail
      // events.)
      const existingRows = await db
        .select({ uid: email_messages.messageUid })
        .from(email_messages)
        .where(
          and(
            eq(email_messages.clientUser, clientUser),
            eq(email_messages.mailbox, mailbox),
            inArray(email_messages.messageUid, chunk),
          ),
        );
      const existingUids = new Set(
        existingRows.map((row) => row.uid).filter((uid) => uid !== null),
      );

      for (const uid of chunk) {
        // FLAGS first (plan §6.1 step 3: "fetch FLAGS ... then reuse
        // transferEmailToDbByUId"): the engine pre-fetches \Seen so the
        // transfer insert carries it without a second FETCH.
        const seen = await fetchMessageSeenFlag(client, uid);
        const transferred = await transferEmailToDbByUId(
          client,
          String(uid),
          mailbox,
          {
            externalConnection: true,
            seen,
          },
        ).catch((error: unknown) => {
          // Fail-fast with uid context (recorded: see module docblock).
          throw new Error(
            `email sync: transfer failed for uid ${uid} in ${mailbox} — ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        });
        cursor = Math.max(cursor, uid);
        processed += 1;
        if (!existingUids.has(uid)) {
          newMessages += 1;
          emit({
            type: "new-mail",
            credentialId,
            mailbox,
            messageId: transferred.id,
            uid,
          });
        }
      }

      emit({
        type: "progress",
        credentialId,
        mailbox,
        processed,
        total: candidates,
      });
    }

    // 4. success (plan §6.1 step 4): idle + the new high-water mark +
    //    the mailbox generation + the sync timestamp; the previous
    //    error (if any) is erased.
    const lastSyncedAt = new Date();
    await db
      .update(emailSyncStates)
      .set({
        status: "idle",
        lastUid: cursor,
        uidValidity: currentValidity,
        lastSyncedAt,
        lastError: null,
      })
      .where(eq(emailSyncStates.id, state.id));

    emit({
      type: "sync-done",
      credentialId,
      mailbox,
      lastUid: cursor,
      newMessages,
      processed,
      lastSyncedAt,
    });

    return {
      ok: true,
      status: "idle",
      credentialId,
      mailbox,
      lastUid: cursor,
      uidValidity: currentValidity,
      candidates,
      processed,
      newMessages,
      lastSyncedAt,
      error: null,
    };
  } catch (error) {
    // 5. error (plan §6.1 step 5): coherent, RETRYABLE state — the
    //    cursor advanced only to the highest successfully transferred
    //    uid, so the next run resumes there; already-transferred
    //    messages are no-ops. uidValidity/lastSyncedAt are left as
    //    they were (a failed run stamps neither).
    const message = error instanceof Error ? error.message : String(error);
    Logger.warn(
      `email sync: sync of ${mailbox} (credential ${credentialId}) failed at cursor uid ${cursor}:`,
      error,
    );
    await db
      .update(emailSyncStates)
      .set({ status: "error", lastUid: cursor, lastError: message })
      .where(eq(emailSyncStates.id, state.id));
    emit({ type: "sync-error", credentialId, mailbox, error: message, lastUid: cursor });

    return {
      ok: false,
      status: "error",
      credentialId,
      mailbox,
      lastUid: cursor,
      uidValidity: state.uidValidity,
      candidates,
      processed,
      newMessages,
      lastSyncedAt: state.lastSyncedAt,
      error: message,
    };
  } finally {
    await client.logout().catch(() => {
      // The connection is already gone; nothing to clean up.
    });
  }
}
