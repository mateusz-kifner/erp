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
} from "./validator";
import type { MetadataType } from "@bluevoid/trpc";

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
  const { clientUsers, mailbox, seen, starred, query, limit, cursor } =
    options;
  if (clientUsers.length === 0) return { messages: [], hasMore: false };

  const db = getDb();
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
    .select({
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
    })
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
};

export default emailMessageService;