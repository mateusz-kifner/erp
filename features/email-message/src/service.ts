// Ported from the legacy app
// (src/server/api/email-message/service.ts).
// Same recorded deviations as the other ported services: lazy getDb()
// instead of an import-time db, and no drizzle prepared statements (the
// legacy `db.query.email_messages.findFirst(...).prepare(...)`
// compile-ahead pattern is replaced by the same plain query builder the
// other services use).
import { getDb, type DB } from "@bluevoid/db";
import {
  email_messages,
  email_messages_to_files,
} from "./schema";
import { orders_to_email_messages } from "@bluevoid/order/schema";
import { eq, inArray } from "drizzle-orm";
import type {
  EmailMessage,
  UpdatedEmailMessage,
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

const emailMessageService = {
  getById,
  getManyByIds,
  create,
  deleteById,
  update,
};

export default emailMessageService;