// Ported from the legacy app
// (src/server/api/email-message/service.ts).
// Same recorded deviations as the other ported services: lazy getDb()
// instead of an import-time db, and no drizzle prepared statements (the
// legacy `db.query.email_messages.findFirst(...).prepare(...)`
// compile-ahead pattern is replaced by the same plain query builder the
// other services use).
//
// Step 6.4 stage S2 (docs/step6-email-modernization-plan.md §3.1/§3.7,
// §9 row S2) adds the inbox read API: the caller's accessible mailbox
// users (via the credential assignment join), the DB-backed list with
// keyset pagination, single-message fetch, folder counts and search.
// Scoping rule: a message is visible iff its `client_user` (the IMAP
// account user) belongs to a credential assigned to the calling user —
// the same assignment relation `getImapAuth` (features/email) walks.
// Deliberately NO protocol filter here: these queries only read the DB
// (the IMAP transport keeps its own protocol check); recorded.
// Step 6.4 stage S5 (docs/step6-email-modernization-plan.md §2 row 13,
// §7 row S5) adds the threading read API: getThread (the sibling query
// over thread_key, conversation order) and listThreadSummaries (the
// thread-grouped list: latest member + count + unread per conversation,
// one window-function pass). Both inherit the S2 scoping + the S2
// thread-key rule (./threading.ts).
// Step 6.4 stage S7 (same plan, §7 row S7, §3.2 Drafts, §4.4 compose
// drafts) adds the draft lifecycle: saveDraft (the upsert behind compose
// + autosave), listDrafts (the Drafts-folder list) and discardDraft (the
// delete — also the send pipeline's consumption op).
import { getDb, type DB } from "@bluevoid/db";
import {
  email_credentials,
  email_credentials_to_users,
} from "@bluevoid/db";
import {
  email_messages,
  email_messages_to_files,
} from "./schema";
import { orders_to_email_messages } from "@bluevoid/order/schema";
import { TRPCError } from "@trpc/server";
import {
  and,
  eq,
  inArray,
  ilike,
  isNull,
  lt,
  or,
  sql,
} from "drizzle-orm";
import type {
  EmailMessage,
  UpdatedEmailMessage,
  EmailListCursor,
  BulkActionOp,
} from "./validator";
import type { MetadataType } from "@bluevoid/trpc";
import {
  getEmailMessageServerOps,
  type EmailFlagChanges,
  type EmailServerOpTarget,
} from "./serverOps";
import { buildReplyHeaders, deriveThreadKey } from "./threading";

type DBType = DB;

async function getById(id: number): Promise<EmailMessage> {
  const db = getDb();
  const emailMessage = await db.query.email_messages.findFirst({
    where: eq(email_messages.id, id),
  });
  if (!emailMessage)
    throw new Error(
      `[EmailMessageService]: Could not find email message with id ${id}`,
    );
  return emailMessage;
}

async function getManyByIds(ids: number[]): Promise<EmailMessage[]> {
  const db = getDb();
  const emailMessages = await db
    .select()
    .from(email_messages)
    .where(inArray(email_messages.id, ids));
  if (emailMessages.length !== ids.length)
    throw new Error(
      `[EmailMessageService]: Could not find email messages with ids ${ids}`,
    );
  return emailMessages;
}

async function create(
  emailMessageData: Partial<EmailMessage>,
  tx: DBType = getDb(),
): Promise<EmailMessage> {
  const newEmailMessage = await tx
    .insert(email_messages)
    .values(emailMessageData)
    .returning();
  if (!newEmailMessage[0])
    throw new Error(
      `[EmailMessageService]: Could not create email message with subject ${emailMessageData?.subject}`,
    );
  return newEmailMessage[0];
}

async function deleteById(
  id: number,
  tx: DBType = getDb(),
): Promise<EmailMessage> {
  await tx
    .delete(orders_to_email_messages)
    .where(eq(orders_to_email_messages.emailMessageId, id));
  await tx
    .delete(email_messages_to_files)
    .where(eq(email_messages_to_files.emailMessageId, id));
  const deletedEmailMessage = await tx
    .delete(email_messages)
    .where(eq(email_messages.id, id))
    .returning();
  if (!deletedEmailMessage[0])
    throw new Error(
      `[EmailMessageService]: Could not delete email message with id ${id}`,
    );
  return deletedEmailMessage[0];
}

async function update(
  emailMessageData: UpdatedEmailMessage & MetadataType,
  tx: DBType = getDb(),
): Promise<EmailMessage> {
  const { id, ...dataToUpdate } = emailMessageData;
  const updatedEmailMessage = await tx
    .update(email_messages)
    .set(dataToUpdate)
    .where(eq(email_messages.id, id))
    .returning();
  if (!updatedEmailMessage[0])
    throw new Error(
      `[EmailMessageService]: Could not update email message with id ${id}`,
    );
  return updatedEmailMessage[0];
}

// ---------------------------------------------------------------------------
// Step 6.4 stage S2 — inbox read API (plan §3.7 query shape, §6.3 counts)
// ---------------------------------------------------------------------------

/**
 * The IMAP account users (`email_credentials.user`) whose credentials
 * are assigned to the calling user via `email_credentials_to_users`.
 * Empty when the user has no credentials — callers short-circuit on it
 * (drizzle `inArray([])` must never be built).
 */
async function getAccessibleClientUsers(
  currentUserId: string,
): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ imapUser: email_credentials.user })
    .from(email_credentials)
    .innerJoin(
      email_credentials_to_users,
      eq(email_credentials_to_users.emailCredentialsId, email_credentials.id),
    )
    .where(eq(email_credentials_to_users.userId, currentUserId));
  return [
    ...new Set(
      rows.map((row) => row.imapUser).filter((user): user is string => user !== null),
    ),
  ];
}

export interface ListEmailMessagesOptions {
  /** From getAccessibleClientUsers; empty => empty page (no query). */
  clientUsers: string[];
  /** Undefined = all folders (search default); string = one folder. */
  mailbox?: string;
  seen?: boolean;
  starred?: boolean;
  /** Case-insensitive subject/from/to/text match. */
  query?: string;
  /** 1-100 (validator); the service fetches limit+1 for hasMore. */
  limit: number;
  /** Keyset cursor from the previous page's last row (plan §3.7). */
  cursor?: EmailListCursor | null;
}

export interface EmailListItem {
  id: number;
  subject: string | null;
  from: string | null;
  to: string | null;
  date: Date | null;
  seen: boolean;
  starred: boolean;
  mailbox: string | null;
  messageId: string | null;
  messageUid: number | null;
  threadKey: string | null;
  /** SQL substring(text, 1, 240) — plan §3.1: derived, not stored. */
  snippet: string | null;
  /** EXISTS over email_messages_to_files — plan §3.1: derived, not stored. */
  hasAttachment: boolean;
}

/**
 * The list-item column set (S2's `EmailListItem` shape) — shared by the
 * flat list and the S5 thread-siblings query so both surfaces return
 * byte-identical member items. snippet/hasAttachment stay derived
 * (plan §3.1: never stored).
 */
const emailListItemSelection = {
  id: email_messages.id,
  subject: email_messages.subject,
  from: email_messages.from,
  to: email_messages.to,
  date: email_messages.date,
  seen: email_messages.seen,
  starred: email_messages.starred,
  mailbox: email_messages.mailbox,
  messageId: email_messages.messageId,
  messageUid: email_messages.messageUid,
  threadKey: email_messages.threadKey,
  snippet: sql<string | null>`substring(${email_messages.text}, 1, 240)`,
  hasAttachment: sql<boolean>`EXISTS (SELECT 1 FROM ${email_messages_to_files} WHERE ${email_messages_to_files.emailMessageId} = ${email_messages.id})`,
};

/**
 * The S2 filter vocabulary (mailbox/seen/starred/query) as scoped WHERE
 * conditions — shared by the flat list and the S5 thread-grouped list
 * (filters apply to thread MEMBERS; the remainder is grouped, recorded
 * decision). The credential scoping is always the first condition.
 */
function buildListConditions(options: ListEmailMessagesOptions) {
  const { clientUsers, mailbox, seen, starred, query } = options;
  const conditions = [inArray(email_messages.clientUser, clientUsers)];
  if (mailbox !== undefined)
    conditions.push(eq(email_messages.mailbox, mailbox));
  if (seen !== undefined) conditions.push(eq(email_messages.seen, seen));
  if (starred !== undefined)
    conditions.push(eq(email_messages.starred, starred));
  if (query !== undefined) {
    const pattern = `%${query}%`;
    const queryCondition = or(
      ilike(email_messages.subject, pattern),
      ilike(email_messages.from, pattern),
      ilike(email_messages.to, pattern),
      ilike(email_messages.text, pattern),
    );
    if (queryCondition) conditions.push(queryCondition);
  }
  return conditions;
}

/**
 * DB-backed message list. Ordering is the indexed
 * (mailbox, date DESC NULLS LAST, id DESC) keyset shape; the cursor
 * predicate keeps NULLS LAST consistent:
 * - cursor.date NOT NULL: everything "after" = date IS NULL (sorts
 *   last) OR date < cursor OR (date = cursor AND id < cursor.id);
 * - cursor.date NULL: only date IS NULL AND id < cursor.id (no
 *   non-null row can sort after a null row in this ordering).
 */
async function listMessages(
  options: ListEmailMessagesOptions,
): Promise<{ messages: EmailListItem[]; hasMore: boolean }> {
  const { clientUsers, limit, cursor } = options;
  if (clientUsers.length === 0) return { messages: [], hasMore: false };

  const db = getDb();
  const conditions = buildListConditions(options);
  if (cursor) {
    // NULLS LAST consistent (see the function comment).
    const cursorCondition =
      cursor.date === null
        ? and(isNull(email_messages.date), lt(email_messages.id, cursor.id))
        : or(
            isNull(email_messages.date),
            lt(email_messages.date, cursor.date),
            and(
              eq(email_messages.date, cursor.date),
              lt(email_messages.id, cursor.id),
            ),
          );
    if (cursorCondition) conditions.push(cursorCondition);
  }

  const rows = await db
    .select(emailListItemSelection)
    .from(email_messages)
    .where(and(...conditions))
    .orderBy(
      sql`${email_messages.date} DESC NULLS LAST`,
      sql`${email_messages.id} DESC`,
    )
    .limit(limit + 1);

  // Chat precedent (features/chat router): fetch limit+1, the extra row
  // only answers hasMore.
  const hasMore = rows.length > limit;
  return { messages: hasMore ? rows.slice(0, limit) : rows, hasMore };
}

/**
 * Full single message + attachment file rows. Authorization by the
 * same clientUsers scoping — a message outside the caller's credentials
 * (or nonexistent) is NOT_FOUND, hiding existence.
 */
async function getMessageWithAttachments(
  id: number,
  clientUsers: string[],
): Promise<EmailMessage & { attachments: unknown[] }> {
  if (clientUsers.length === 0)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "emailMessage not found",
    });
  const db = getDb();
  const message = await db.query.email_messages.findFirst({
    where: and(
      eq(email_messages.id, id),
      inArray(email_messages.clientUser, clientUsers),
    ),
    with: { attachments: { with: { files: true } } },
  });
  if (!message)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "emailMessage not found",
    });
  const { attachments, ...rest } = message;
  return { ...rest, attachments: attachments.map((link) => link.files) };
}

export interface FolderCount {
  mailbox: string | null;
  unread: number;
  total: number;
}

/**
 * Per-folder counts for the sidebar badges (plan §6.3): one grouped
 * query over the caller's messages — total + count(*) FILTER (WHERE NOT
 * seen). Mailboxes with zero rows are simply absent (the UI renders
 * folder lists from its own folder tree).
 */
async function getFolderCounts(
  clientUsers: string[],
): Promise<FolderCount[]> {
  if (clientUsers.length === 0) return [];
  const db = getDb();
  return db
    .select({
      mailbox: email_messages.mailbox,
      total: sql<number>`count(*)::int`,
      unread: sql<number>`count(*) FILTER (WHERE ${email_messages.seen} = false)::int`,
    })
    .from(email_messages)
    .where(inArray(email_messages.clientUser, clientUsers))
    .groupBy(email_messages.mailbox);
}

/**
 * Drizzle's PgTimestamp.mapFromDriverValue for naive timestamps, applied
 * verbatim: raw queries (db.execute) hand date columns back as STRINGS
 * (the UTC wall-clock the builder wrote via toISOString), while the
 * typed builder converts them with `new Date(value + "+0000")` — the
 * same parse this helper applies, so listThreads' dates are identical
 * to the S2 builder queries' (and a driver that already returns Dates
 * passes through unchanged).
 */
function mapTimestamp(value: Date | string | null): Date | null {
  if (value === null) return null;
  if (typeof value === "string") return new Date(`${value}+0000`);
  return value;
}

// ---------------------------------------------------------------------------
// Step 6.4 stage S5 — threading (plan §2 row 13, §3.1 thread_key, §7 row
// S5: the `email.thread(key)` sibling query + the thread-grouped list
// "latest + count"). Both inherit the S2 thread-key rule (./threading.ts
// — firstReference ?? ownMessageId ?? normalizeSubject; S5 builds on the
// columns S2's transfer.ts fills, it does not re-derive them) and the S2
// credential scoping. No IMAP involvement: threads are a DB grouping.
// ---------------------------------------------------------------------------

function threadNotFound(): TRPCError {
  // Existence hiding, the S2 getMessage rule: a foreign key (another
  // credential's thread), an unknown key and a credential-less caller
  // are indistinguishable.
  return new TRPCError({ code: "NOT_FOUND", message: "thread not found" });
}

/**
 * `thread(key)` — every accessible member of one conversation, in
 * conversation order (date ASC NULLS LAST, id ASC — oldest first, the
 * reading pane renders the thread like a dialogue; undated members sort
 * last, the same NULLS LAST convention the flat list uses). Members
 * carry the list-item shape (snippet + hasAttachment, NO full bodies —
 * S2's payload discipline; the UI expands a sibling through the existing
 * getMessage). The thread spans folders (no mailbox filter — the seeded
 * 4-message thread mixes INBOX and Sent on purpose). Zero accessible
 * members => NOT_FOUND.
 */
async function getThread(
  key: string,
  clientUsers: string[],
): Promise<EmailListItem[]> {
  if (clientUsers.length === 0) throw threadNotFound();
  const db = getDb();
  const members = await db
    .select(emailListItemSelection)
    .from(email_messages)
    .where(
      and(
        eq(email_messages.threadKey, key),
        inArray(email_messages.clientUser, clientUsers),
      ),
    )
    .orderBy(
      sql`${email_messages.date} ASC NULLS LAST`,
      sql`${email_messages.id} ASC`,
    );
  if (members.length === 0) throw threadNotFound();
  return members;
}

export interface ThreadSummary {
  /**
   * The grouping key (S2's chain). `null` only for keyless singleton
   * groups — a message with nothing to group on forms its own group
   * rather than vanishing from the conversation view (see the partition
   * note in listThreadSummaries).
   */
  threadKey: string | null;
  /** Members of the conversation WITHIN the query's filter scope. */
  messageCount: number;
  /** Unread members within the filter scope (drives the row's bold dot). */
  unreadCount: number;
  /** The newest member (list-item shape) — the thread row itself. */
  latest: EmailListItem;
}

/** Same input vocabulary as the flat list (listThreadsZodSchema IS the
 * list schema); `clientUsers` comes from getAccessibleClientUsers. */
export type ListThreadsOptions = ListEmailMessagesOptions;

/**
 * `listThreads` — the thread-grouped list (plan §7 row S5: "list groups
 * threads (latest + count)", §2 row 13's minimal bar). One row per
 * conversation: the newest member + member count + unread count.
 *
 * Shape of the query: one window-function pass. Members are filtered
 * FIRST (the S2 vocabulary — filter, then group the remainder), each
 * member is ranked inside its thread partition, and only rank 1
 * (the latest member) survives as a group row. Keyset pagination then
 * applies to the GROUP positions (the cursor filters AFTER the ranking
 * — filtering before would re-surface threads whose newer member was
 * already shown on an earlier page).
 *
 * Partition note (recorded decision): `PARTITION BY thread_key IS NOT
 * NULL, COALESCE(thread_key, id::text)` — rows WITHOUT a thread_key
 * (nothing to group on: no references, no Message-ID, no subject) each
 * form their OWN singleton group instead of all lumping into one
 * pseudo-thread (plain GROUP BY / PARTITION BY thread_key treats NULLs
 * as equal). The boolean discriminator keeps a keyless row's id from
 * ever colliding with a real key.
 */
async function listThreadSummaries(
  options: ListThreadsOptions,
): Promise<{ threads: ThreadSummary[]; hasMore: boolean }> {
  const { clientUsers, limit, cursor } = options;
  if (clientUsers.length === 0) return { threads: [], hasMore: false };

  const db = getDb();
  const conditions = buildListConditions(options);
  const where = and(...conditions);
  if (!where) return { threads: [], hasMore: false }; // unreachable: clientUsers non-empty

  // NULL-key singletons (see the function comment).
  const partition = sql`${email_messages.threadKey} IS NOT NULL, COALESCE(${email_messages.threadKey}, ${email_messages.id}::text)`;

  // The cursor filters GROUP positions (post-ranking), same NULLS LAST
  // shape as the flat list's — but against the `ranked` alias, since
  // email_messages is not in the outer scope. The date goes as an ISO
  // string: the builder converts cursor Dates via PgTimestamp.
  // mapToDriverValue (toISOString) and porscher cannot bind Date
  // instances in raw templates; Postgres drops the "Z" when casting the
  // parameter to the naive timestamp column — the exact comparison the
  // S2 builder already proves.
  const rankedCursor = cursor
    ? cursor.date === null
      ? sql`AND ranked.date IS NULL AND ranked.id < ${cursor.id}`
      : sql`AND (ranked.date IS NULL OR ranked.date < ${cursor.date.toISOString()} OR (ranked.date = ${cursor.date.toISOString()} AND ranked.id < ${cursor.id}))`
    : sql``;

  // Raw SQL (the seed.ts countTable precedent for db.execute's shape):
  // window functions + a derived-table cursor have no drizzle-builder
  // equivalent. Every dynamic value is a bound parameter (drizzle
  // fragments for the conditions/columns, ${} for the cursor/limit);
  // table/column names are static schema identifiers.
  //
  // Two driver-shape facts this query must handle (found by the gated
  // tests, verified against the installed drizzle 0.45.4 + porscher):
  // 1. node-postgres/porscher return bigint as a STRING — the window
  //    counts are cast to int IN SQL (`count(*)::int OVER w` is a syntax
  //    error; the cast wraps the whole window call).
  // 2. Raw queries arrive with date columns as STRINGS ("YYYY-MM-DD
  //    HH:MM:SS.fff" — the UTC wall-clock drizzle's toISOString wrote),
  //    while the typed builder compensates via PgTimestamp.
  //    mapFromDriverValue. mapTimestamp below applies that exact same
  //    conversion, so listThreads returns the same Date values the S2
  //    builder queries do.
  const rows = (await db.execute(sql`
    SELECT ranked.*
    FROM (
      SELECT
        email_messages.id,
        email_messages.subject,
        email_messages."from",
        email_messages."to",
        email_messages.date,
        email_messages.seen,
        email_messages.starred,
        email_messages.mailbox,
        email_messages.message_id,
        email_messages.message_uid,
        email_messages.thread_key,
        substring(email_messages.text, 1, 240) AS snippet,
        EXISTS (
          SELECT 1
          FROM email_messages_to_files
          WHERE email_messages_to_files.email_messages_id = email_messages.id
        ) AS has_attachment,
        (count(*) OVER w)::int AS message_count,
        (count(*) FILTER (WHERE NOT email_messages.seen) OVER w)::int AS unread_count,
        row_number() OVER (
          w
          ORDER BY email_messages.date DESC NULLS LAST,
                   email_messages.id DESC
        ) AS rn
      FROM email_messages
      WHERE ${where}
      WINDOW w AS (PARTITION BY ${partition})
    ) ranked
    WHERE ranked.rn = 1
    ${rankedCursor}
    ORDER BY ranked.date DESC NULLS LAST, ranked.id DESC
    LIMIT ${limit + 1}
  `)) as unknown as Array<{
    id: number;
    subject: string | null;
    from: string | null;
    to: string | null;
    date: Date | string | null;
    seen: boolean;
    starred: boolean;
    mailbox: string | null;
    message_id: string | null;
    message_uid: number | null;
    thread_key: string | null;
    snippet: string | null;
    has_attachment: boolean;
    message_count: number;
    unread_count: number;
  }>;

  // Chat precedent (features/chat router): fetch limit+1, the extra row
  // only answers hasMore.
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const threads: ThreadSummary[] = page.map((row) => ({
    threadKey: row.thread_key,
    messageCount: row.message_count,
    unreadCount: row.unread_count,
    latest: {
      id: row.id,
      subject: row.subject,
      from: row.from,
      to: row.to,
      date: mapTimestamp(row.date),
      seen: row.seen,
      starred: row.starred,
      mailbox: row.mailbox,
      messageId: row.message_id,
      messageUid: row.message_uid,
      threadKey: row.thread_key,
      snippet: row.snippet,
      hasAttachment: row.has_attachment,
    },
  }));
  return { threads, hasMore };
}

// ---------------------------------------------------------------------------
// Step 6.4 stage S3 — flag mutations + bulk actions (plan §9 row S3,
// §3.1 seen/starred, §3.2 folder semantics). The DB mutation is the
// contract; the IMAP STORE/MOVE counterpart is best-effort through the
// serverOps seam (see ./serverOps.ts — the dependency runs the other
// way, so the email feature injects its ImapFlow implementation).
// ---------------------------------------------------------------------------

function messageNotFound(): TRPCError {
  // Same existence-hiding error getMessage throws (S2): foreign and
  // unknown ids are indistinguishable.
  return new TRPCError({ code: "NOT_FOUND", message: "emailMessage not found" });
}

/**
 * Rows that can address a server message: a non-null clientUser (the
 * delegate resolves it to a credential), the SOURCE mailbox, the uid
 * and the stored uid_validity (the staleness guard). DB-side Sent/
 * Drafts rows (no uid) and unsynced rows (no validity) stay DB-only.
 */
function toServerOpTargets(rows: EmailMessage[]): EmailServerOpTarget[] {
  const targets: EmailServerOpTarget[] = [];
  for (const row of rows) {
    if (
      row.clientUser !== null &&
      row.mailbox !== null &&
      row.messageUid !== null &&
      row.uidValidity !== null
    ) {
      targets.push({
        clientUser: row.clientUser,
        mailbox: row.mailbox,
        uid: row.messageUid,
        uidValidity: row.uidValidity,
      });
    }
  }
  return targets;
}

/**
 * Best-effort invocation of the registered server ops. Never throws:
 * the DB mutation already committed (plan §3.2, §8 risk 4 — the DB is
 * the source of truth for UI state), so a server failure is logged,
 * not propagated.
 */
async function applyServerOps(
  run: (
    ops: NonNullable<ReturnType<typeof getEmailMessageServerOps>>,
  ) => Promise<void> | undefined,
): Promise<void> {
  const ops = getEmailMessageServerOps();
  if (!ops) return;
  try {
    await run(ops);
  } catch (error) {
    console.error(
      "[email-message] best-effort IMAP server op failed:",
      error,
    );
  }
}

export interface MutateMessagesOptions {
  ids: number[];
  /** From getAccessibleClientUsers; empty => NOT_FOUND (no query). */
  clientUsers: string[];
  /** DB column changes (flag ops). Mutually exclusive with `moveTo`. */
  changes?: EmailFlagChanges;
  /** DB mailbox move (trash/move ops): the new folder. */
  moveTo?: string;
}

/**
 * Shared core of setSeen/setStarred/bulkAction:
 * 1. resolve the rows scoped to the caller's credentials (existence-
 *    hiding NOT_FOUND when none resolve — partial bulk applies to the
 *    accessible subset and reports its count);
 * 2. one UPDATE for the resolved ids (the pre-move rows are read first
 *    so the IMAP MOVE carries the SOURCE mailbox);
 * 3. best-effort server ops for the uid-bearing rows: STORE for flag
 *    changes, MOVE for `moveTo` (rows already in the destination folder
 *    need no MOVE; flag STOREs are issued even when the DB value did
 *    not change — they are idempotent and converge any server/DB
 *    divergence, recorded).
 * Returns the updated rows.
 */
async function mutateMessages(
  options: MutateMessagesOptions,
): Promise<EmailMessage[]> {
  const { ids, clientUsers, changes, moveTo } = options;
  if (clientUsers.length === 0) throw messageNotFound();

  const db = getDb();
  const rows = await db
    .select()
    .from(email_messages)
    .where(
      and(
        inArray(email_messages.id, ids),
        inArray(email_messages.clientUser, clientUsers),
      ),
    );
  if (rows.length === 0) throw messageNotFound();

  const updated = await db
    .update(email_messages)
    .set(moveTo !== undefined ? { mailbox: moveTo } : { ...changes })
    .where(inArray(email_messages.id, rows.map((row) => row.id)))
    .returning();

  // Best-effort IMAP counterpart (S3). Recorded: metadata columns
  // (updated_at/updated_by_id) are deliberately NOT touched — flags are
  // volatile UI state, not content edits, and a 500-row bulk would
  // stamp the last actor over everyone. No targets => no seam call at
  // all (DB-only rows: Sent/Drafts without uid, unsynced rows without
  // a stored validity).
  if (moveTo !== undefined) {
    const moveTargets = toServerOpTargets(rows).filter(
      (target) => target.mailbox !== moveTo,
    );
    if (moveTargets.length > 0) {
      await applyServerOps((ops) =>
        ops.moveMessages?.(moveTargets, moveTo),
      );
    }
  } else {
    const flagTargets = toServerOpTargets(rows);
    if (flagTargets.length > 0) {
      await applyServerOps((ops) =>
        ops.storeFlags?.(flagTargets, changes ?? {}),
      );
    }
  }

  return updated;
}

async function setSeen(
  id: number,
  seen: boolean,
  clientUsers: string[],
): Promise<EmailMessage> {
  const [row] = await mutateMessages({
    ids: [id],
    changes: { seen },
    clientUsers,
  });
  if (!row) throw messageNotFound();
  return row;
}

async function setStarred(
  id: number,
  starred: boolean,
  clientUsers: string[],
): Promise<EmailMessage> {
  const [row] = await mutateMessages({
    ids: [id],
    changes: { starred },
    clientUsers,
  });
  if (!row) throw messageNotFound();
  return row;
}

export interface BulkActionResult {
  /** Rows resolved + updated (unique; duplicates in `ids` collapse). */
  updated: number;
}

/**
 * `bulkAction(ids, op)` — plan §9 row S3. Flag ops map to column
 * changes; trash/move map to the §3.2 mailbox move (trash => the
 * DB-side "Trash" folder; move => the given destination). The dedicated
 * folder lifecycle (moveMessage/permanentDelete/restore) is S4.
 */
async function bulkAction(
  ids: number[],
  op: BulkActionOp,
  clientUsers: string[],
  destination?: string,
): Promise<BulkActionResult> {
  const flagOps: Record<string, EmailFlagChanges | undefined> = {
    seen: { seen: true },
    unseen: { seen: false },
    star: { starred: true },
    unstar: { starred: false },
  };
  const changes = flagOps[op];
  const updated = await mutateMessages({
    ids,
    clientUsers,
    ...(changes ? { changes } : { moveTo: op === "trash" ? "Trash" : destination }),
  });
  return { updated: updated.length };
}

// ---------------------------------------------------------------------------
// Step 6.4 stage S4 — folder lifecycle (plan §7 row S4, §3.2): the
// dedicated moveMessage/restore/permanentDelete procedures. Moves ride
// the S3 mutateMessages core (DB mailbox update + best-effort MOVE
// carrying the SOURCE mailbox; special-use provisioning for system-
// folder destinations is the delegate's job — server-ops.ts). Permanent
// delete is the purge: FK-ordered row removal (§3.2, the stage-D
// hygiene note) + best-effort IMAP DELETE+EXPUNGE through the same
// seam. The DB mutation stays the contract in all three.
// ---------------------------------------------------------------------------

/** The folder restore returns a message to (plan §3.2 Trash semantics). */
const RESTORE_TARGET_MAILBOX = "INBOX";

/**
 * `moveMessage(id, mailbox)` — the dedicated single-message move
 * (plan §7 row S4: Archive/Trash/Sent/any IMAP path). Same core as the
 * S3 bulk move: rows already in the destination are filtered out of
 * the server MOVE (the DB update is then a no-op value), and the MOVE
 * target carries the SOURCE mailbox collected pre-update.
 */
async function moveMessage(
  id: number,
  mailbox: string,
  clientUsers: string[],
): Promise<EmailMessage> {
  const [row] = await mutateMessages({
    ids: [id],
    clientUsers,
    moveTo: mailbox,
  });
  if (!row) throw messageNotFound();
  return row;
}

/**
 * `restore(id)` — move a message back to INBOX (the Trash view's
 * "restore" action). Recorded decision: the destination is INBOX
 * regardless of the current folder — a stricter Trash-only check would
 * add a failure mode the UI never hits (it only offers restore from
 * Trash), and the move is otherwise identical to moveMessage.
 */
async function restore(id: number, clientUsers: string[]): Promise<EmailMessage> {
  return moveMessage(id, RESTORE_TARGET_MAILBOX, clientUsers);
}

export interface PermanentDeleteResult {
  /** Rows resolved + deleted (unique; duplicates in `ids` collapse). */
  deleted: number;
}

/**
 * `permanentDelete(ids)` — the purge (plan §3.2): DB rows + join rows
 * in FK order (the stage-D hygiene note — the same order the legacy
 * deleteById uses), then best-effort IMAP DELETE+EXPUNGE for the
 * uid-bearing rows. Referenced `files` rows are NOT deleted (the legacy
 * deleteById keeps them too — a file row may back other records;
 * recorded). Partial batch: unresolvable ids silently excluded
 * (existence hiding); zero resolved → NOT_FOUND. Sequential statements,
 * no transaction — the shape the legacy deleteById already uses.
 */
async function permanentDelete(
  ids: number[],
  clientUsers: string[],
): Promise<PermanentDeleteResult> {
  if (clientUsers.length === 0) throw messageNotFound();
  const db = getDb();
  const rows = await db
    .select()
    .from(email_messages)
    .where(
      and(
        inArray(email_messages.id, ids),
        inArray(email_messages.clientUser, clientUsers),
      ),
    );
  if (rows.length === 0) throw messageNotFound();
  const resolvedIds = rows.map((row) => row.id);
  // Targets collected BEFORE the delete — the wire op needs the SOURCE
  // mailbox (uid_validity-guarded, plan §3.1).
  const targets = toServerOpTargets(rows);

  // FK order (plan §3.2, stage-D hygiene note): join rows first, then
  // the messages themselves.
  await db
    .delete(orders_to_email_messages)
    .where(inArray(orders_to_email_messages.emailMessageId, resolvedIds));
  await db
    .delete(email_messages_to_files)
    .where(inArray(email_messages_to_files.emailMessageId, resolvedIds));
  const deleted = await db
    .delete(email_messages)
    .where(inArray(email_messages.id, resolvedIds))
    .returning({ id: email_messages.id });

  // Best-effort IMAP purge — the DB delete already committed (source of
  // truth, §8 risk 4); a server failure is logged, never propagated.
  if (targets.length > 0) {
    await applyServerOps((ops) => ops.deleteMessages?.(targets));
  }

  return { deleted: deleted.length };
}

// ---------------------------------------------------------------------------
// Step 6.4 stage S7 — drafts (plan §7 row S7: `email.saveDraft` (upsert
// by id, mailbox='Drafts'), `email.listDrafts`, `email.discardDraft`;
// §3.2 DB-only Drafts; §4.4 "debounced autosave (2 s) + on close ...
// opening a draft restores fields; sending deletes the draft row").
//
// A draft is an email_messages row with mailbox='Drafts': no Message-ID
// until send assigns one (its thread key falls back to normalizeSubject —
// the seeded draft's exact shape, §3.1's third branch), no uid (DB-only:
// the server Drafts APPEND is deferred with two-way sync, §3.2), and
// client_user = the credential's account user (the §3.2 Sent-row pattern).
// Nothing here talks IMAP — drafts never exist on a server in v1. The
// send pipeline (features/email ./send.ts) consumes a draft on success by
// calling discardDraft (§4.4).
// ---------------------------------------------------------------------------

/** The DB-side system folder every draft lives in (§3.2). */
const DRAFTS_MAILBOX = "Drafts";

export interface SaveDraftOptions {
  currentUserId: string;
  /** The upsert key: absent => create, present => overwrite that draft. */
  id?: number;
  credentialId: number;
  to?: string[];
  subject?: string;
  html?: string;
  text?: string;
  replyToMessageId?: number;
}

/**
 * Resolve a credential ASSIGNED to the caller — the send pipeline's gate
 * shape (same NOT_FOUND + message; existence hidden). Draft rows derive
 * their client_user/from from it, so an unassigned credential can never
 * back a draft.
 */
async function getAssignedCredential(
  currentUserId: string,
  credentialId: number,
): Promise<{ id: number; user: string | null }> {
  const db = getDb();
  const [row] = await db
    .select({ id: email_credentials.id, user: email_credentials.user })
    .from(email_credentials)
    .innerJoin(
      email_credentials_to_users,
      eq(email_credentials_to_users.emailCredentialsId, email_credentials.id),
    )
    .where(
      and(
        eq(email_credentials.id, credentialId),
        eq(email_credentials_to_users.userId, currentUserId),
      ),
    );
  if (!row)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "emailCredentials not found",
    });
  return row;
}

/**
 * The draft's threading columns (the §4.4 carry rule). With a reply
 * target: In-Reply-To/References via the shared S5-handoff rule
 * (threading.ts's buildReplyHeaders — the SAME derivation the send path
 * applies) and thread_key = the first reference (the draft groups into
 * the thread it answers). Without one: the plain subject fallback —
 * normalizeSubject (the seeded draft's shape; null for an empty subject,
 * so the S5 keyless-singleton rule applies). Targets resolve under the
 * caller's credential scoping — foreign/unknown => NOT_FOUND (the S2
 * existence hiding; recorded: an autosave whose target was permanently
 * deleted fails loudly rather than silently keeping stale threading).
 */
async function resolveDraftThreading(
  currentUserId: string,
  replyToMessageId: number | undefined,
  subject: string | null | undefined,
): Promise<{
  inReplyTo: string | null;
  messageReferences: string | null;
  threadKey: string | null;
}> {
  if (replyToMessageId === undefined) {
    return {
      inReplyTo: null,
      messageReferences: null,
      threadKey: deriveThreadKey({ subject }),
    };
  }
  const clientUsers = await getAccessibleClientUsers(currentUserId);
  const db = getDb();
  const target =
    clientUsers.length === 0
      ? undefined
      : await db.query.email_messages.findFirst({
          where: and(
            eq(email_messages.id, replyToMessageId),
            inArray(email_messages.clientUser, clientUsers),
          ),
        });
  if (!target)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "emailMessage not found",
    });
  const { inReplyTo, references } = buildReplyHeaders(target);
  return {
    inReplyTo,
    messageReferences: references.length > 0 ? references.join(" ") : null,
    threadKey: deriveThreadKey({
      messageReferences: references,
      // A draft has no own Message-ID — the references (or the subject
      // fallback when the target carried neither) carry the key.
      messageId: null,
      subject,
    }),
  };
}

/**
 * `saveDraft` — the upsert behind compose + autosave (§4.4). Create: a
 * new Drafts row (client_user/from from the assigned credential,
 * date = now, no Message-ID, threading per resolveDraftThreading).
 * Update (id given): PATCH semantics — only the fields present in the
 * input are overwritten (autosave sends the full compose state every
 * time, but a partial save never blanks what it omits — the plan's
 * "autosave overwrite" is exactly the repeated-same-id case); the row
 * must resolve under the caller's scoping AND still be in Drafts
 * (foreign/unknown/non-draft => NOT_FOUND — a draft id can never
 * overwrite an INBOX/Sent row). Ownership follows the input
 * credentialId (the row re-stamps client_user/from when the caller
 * passes a different ASSIGNED account; an unassigned one 404s before any
 * write). date = now on every save: the drafts list orders by
 * last-edited (recorded).
 */
async function saveDraft(options: SaveDraftOptions): Promise<EmailMessage> {
  const db = getDb();
  const credential = await getAssignedCredential(
    options.currentUserId,
    options.credentialId,
  );
  const date = new Date();

  // Recipients: trim, drop empties, join ", " (the `to` column / To-
  // header shape). Absent => keep the existing value (update); an
  // empty/cleared list => null.
  let toColumn: string | null | undefined;
  if (options.to !== undefined) {
    const joined = options.to
      .map((address) => address.trim())
      .filter(Boolean)
      .join(", ");
    toColumn = joined === "" ? null : joined;
  }

  if (options.id === undefined) {
    // ── create ──
    const threading = await resolveDraftThreading(
      options.currentUserId,
      options.replyToMessageId,
      options.subject,
    );
    const [created] = await db
      .insert(email_messages)
      .values({
        subject: options.subject ?? null,
        from: credential.user ?? "",
        to: toColumn ?? null,
        date,
        html: options.html ?? null,
        text: options.text ?? null,
        // No Message-ID on drafts — send assigns one (§4.4). The seeded
        // draft carries the same shape (S1b).
        messageId: null,
        mailbox: DRAFTS_MAILBOX,
        clientUser: credential.user ?? null,
        inReplyTo: threading.inReplyTo,
        messageReferences: threading.messageReferences,
        threadKey: threading.threadKey,
        seen: false,
        starred: false,
        createdById: options.currentUserId,
        updatedById: options.currentUserId,
      })
      .returning();
    if (!created)
      throw new Error("[email-message] Could not create the draft row");
    return created;
  }

  // ── update (autosave overwrite; PATCH semantics) ──
  const clientUsers = await getAccessibleClientUsers(options.currentUserId);
  const [existing] = await db
    .select()
    .from(email_messages)
    .where(
      and(
        eq(email_messages.id, options.id),
        eq(email_messages.mailbox, DRAFTS_MAILBOX),
        inArray(email_messages.clientUser, clientUsers),
      ),
    );
  if (!existing) throw messageNotFound();

  // Effective subject (PATCH: absent => keep the stored value).
  const effectiveSubject =
    options.subject !== undefined ? options.subject : existing.subject;

  // Threading: an explicit replyToMessageId re-derives the columns (the
  // §4.4 carry rule); otherwise the stored chain is kept and the key is
  // recomputed — references (when present) dominate the subject, so a
  // reply draft's key stays stable across subject edits.
  let inReplyTo: string | null;
  let messageReferences: string | null;
  if (options.replyToMessageId !== undefined) {
    const derived = await resolveDraftThreading(
      options.currentUserId,
      options.replyToMessageId,
      effectiveSubject,
    );
    inReplyTo = derived.inReplyTo;
    messageReferences = derived.messageReferences;
  } else {
    inReplyTo = existing.inReplyTo;
    messageReferences = existing.messageReferences;
  }
  const threadKey = deriveThreadKey({
    messageReferences,
    messageId: null,
    subject: effectiveSubject,
  });

  const [updated] = await db
    .update(email_messages)
    .set({
      ...(options.subject !== undefined ? { subject: options.subject } : {}),
      ...(toColumn !== undefined ? { to: toColumn } : {}),
      ...(options.html !== undefined ? { html: options.html } : {}),
      ...(options.text !== undefined ? { text: options.text } : {}),
      from: credential.user ?? "",
      clientUser: credential.user ?? null,
      date,
      inReplyTo,
      messageReferences,
      threadKey,
      updatedAt: date,
      updatedById: options.currentUserId,
    })
    .where(eq(email_messages.id, options.id))
    .returning();
  if (!updated) throw messageNotFound();
  return updated;
}

export interface ListDraftsOptions {
  currentUserId: string;
  /** From getAccessibleClientUsers; empty => empty page (no query). */
  clientUsers: string[];
  /** Assigned-credential filter; unassigned => NOT_FOUND. */
  credentialId?: number;
  limit: number;
  cursor?: EmailListCursor | null;
}

/**
 * `listDrafts` — the Drafts-folder list (§7 row S7). Reuses the S2 list
 * machinery (listMessages) with the mailbox pinned to 'Drafts': the same
 * list-item shape (snippet + hasAttachment, NO full bodies — the S2
 * payload discipline; compose restores a draft through the existing
 * getMessage), the same keyset pagination, ordered by date DESC — the
 * draft date is the last-saved time, so the list orders by
 * most-recently-edited first (recorded). The optional credentialId
 * narrows to one assigned account (the per-account drafts view); an
 * unassigned id => NOT_FOUND (the send-boundary existence hiding).
 */
async function listDrafts(
  options: ListDraftsOptions,
): Promise<{ messages: EmailListItem[]; hasMore: boolean }> {
  const { clientUsers, limit, cursor } = options;
  if (clientUsers.length === 0) return { messages: [], hasMore: false };

  let scopedClientUsers = clientUsers;
  if (options.credentialId !== undefined) {
    const credential = await getAssignedCredential(
      options.currentUserId,
      options.credentialId,
    );
    // The credential's own account — draft rows never carry a null
    // client_user, so the filter resolves to exactly that user.
    scopedClientUsers = credential.user === null ? [] : [credential.user];
  }

  return listMessages({
    clientUsers: scopedClientUsers,
    mailbox: DRAFTS_MAILBOX,
    limit,
    cursor,
  });
}

/**
 * `discardDraft(id)` — delete one draft row (§7 row S7). Scoped +
 * Drafts-pinned: a foreign/unknown id or an id that is NOT in Drafts =>
 * NOT_FOUND (the S2 existence hiding; the invariant "discard only
 * discards drafts" — an INBOX/Sent row can never be discarded through
 * it). The purge is FK-ordered (the permanentDelete shape: join rows
 * first, then the message — a draft that ever carries attachment joins
 * must not strand them); referenced `files` rows are kept (the legacy
 * deleteById / S4 parity). No server ops: drafts are DB-only in v1
 * (§3.2 — no uid, no IMAP counterpart). The send pipeline calls this as
 * its consumption op (§4.4 "sending deletes the draft row").
 */
async function discardDraft(
  id: number,
  clientUsers: string[],
): Promise<EmailMessage> {
  if (clientUsers.length === 0) throw messageNotFound();
  const db = getDb();
  const [row] = await db
    .select()
    .from(email_messages)
    .where(
      and(
        eq(email_messages.id, id),
        eq(email_messages.mailbox, DRAFTS_MAILBOX),
        inArray(email_messages.clientUser, clientUsers),
      ),
    );
  if (!row) throw messageNotFound();

  // FK order (the permanentDelete shape): join rows first, then the row.
  await db
    .delete(orders_to_email_messages)
    .where(eq(orders_to_email_messages.emailMessageId, id));
  await db
    .delete(email_messages_to_files)
    .where(eq(email_messages_to_files.emailMessageId, id));
  const [deleted] = await db
    .delete(email_messages)
    .where(eq(email_messages.id, id))
    .returning();
  if (!deleted) throw messageNotFound();
  return deleted;
}

const emailMessageService = {
  getById,
  getManyByIds,
  create,
  deleteById,
  update,
  // Step 6.4 S2 (inbox read API).
  getAccessibleClientUsers,
  listMessages,
  getMessageWithAttachments,
  getFolderCounts,
  // Step 6.4 S3 (flags + bulk).
  setSeen,
  setStarred,
  bulkAction,
  // Step 6.4 S4 (folder lifecycle).
  moveMessage,
  restore,
  permanentDelete,
  // Step 6.4 S5 (threading).
  getThread,
  listThreadSummaries,
  // Step 6.4 S7 (drafts).
  saveDraft,
  listDrafts,
  discardDraft,
};

export default emailMessageService;