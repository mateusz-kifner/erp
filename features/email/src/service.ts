// Ported from the legacy app
// (src/server/api/email/service.ts).
// Same recorded deviations as the other ported services: lazy getDb()
// instead of an import-time db, and no drizzle prepared statements (the
// legacy `db.query.email_credentials.findFirst(...).prepare(...)`
// compile-ahead pattern is replaced by the same plain query builder the
// customer/product/expense services use).
import { getDb, type DB } from "@bluevoid/db";
import { email_credentials } from "./schema";
import { eq } from "drizzle-orm";
import type {
  EmailCredential,
  UpdatedEmailCredential,
} from "./validator";
import type { MetadataType } from "@bluevoid/trpc";

type DBType = DB;

async function getById(id: number): Promise<EmailCredential> {
  const db = getDb();
  const emailCredential = await db.query.email_credentials.findFirst({
    where: eq(email_credentials.id, id),
  });
  if (!emailCredential)
    throw new Error(
      `[EmailCredentialService]: Could not find email credential with id ${id}`,
    );
  return emailCredential;
}

async function create(
  emailCredentialData: Partial<EmailCredential>,
  tx: DBType = getDb(),
): Promise<EmailCredential> {
  const newEmailCredential = await tx
    .insert(email_credentials)
    .values(emailCredentialData)
    .returning();
  if (!newEmailCredential[0])
    throw new Error(
      `[EmailCredentialService]: Could not create email credentials with user ${emailCredentialData?.user}`,
    );
  return newEmailCredential[0];
}

async function deleteById(
  id: number,
  tx: DBType = getDb(),
): Promise<EmailCredential> {
  const deletedEmailCredential = await tx
    .delete(email_credentials)
    .where(eq(email_credentials.id, id))
    .returning();
  if (!deletedEmailCredential[0])
    throw new Error(
      `[EmailCredentialService]: Could not delete email credentials with id ${id}`,
    );
  return deletedEmailCredential[0];
}

async function update(
  emailCredentialData: UpdatedEmailCredential & MetadataType,
  tx: DBType = getDb(),
): Promise<EmailCredential> {
  const { id, ...dataToUpdate } = emailCredentialData;
  const updatedEmailCredential = await tx
    .update(email_credentials)
    .set(dataToUpdate)
    .where(eq(email_credentials.id, id))
    .returning();
  if (!updatedEmailCredential[0])
    throw new Error(
      `[EmailCredentialService]: Could not update email credentials with id ${id}`,
    );
  return updatedEmailCredential[0];
}

const emailCredentialService = { getById, create, deleteById, update };

export default emailCredentialService;