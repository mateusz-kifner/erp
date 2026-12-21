// Ported 1:1 from the legacy app (src/server/api/file/service.ts).
//
// Recorded deviations (stage E — same calls as the stage-D order/email
// services):
// - Lazy `getDb()` instead of the legacy import-time `db`.
// - No drizzle prepared statements (drizzle 0.45 builder generics);
//   `getManyByIds` uses `inArray` for the same "find by id list"
//   semantics as legacy's `eq(id, placeholder)` + prepared execute.
// - Legacy quirk kept VERBATIM: `getManyByIds` throws when EVERY id
//   WAS found (`files.length === ids.length`) — an inverted condition
//   (the error message says "could not find" while firing on success).
//   Faithful port; recorded, not fixed. No ported page calls it (the
//   legacy app only used it from its own order test), so the quirk is
//   inert in the UI either way.
import { getDb, type DB } from "@bluevoid/db";
import { files } from "./schema";
import { eq, inArray } from "drizzle-orm";
import type { MetadataType } from "@bluevoid/trpc";
import type { File, NewFile, UpdatedFile } from "./validator";
import { baseUrl } from "./config";

type DBType = DB;

async function getById(id: number): Promise<File> {
  const db = getDb();
  const file = await db.query.files.findFirst({
    where: eq(files.id, id),
  });
  if (!file)
    throw new Error(`[FileService]: Could not find file with id ${id}`);
  return {
    ...file,
    url: `${baseUrl}${file?.filename}?token=${file?.token}`,
  };
}

async function getManyByIds(ids: number[]): Promise<File[]> {
  const db = getDb();
  const found = await db
    .select()
    .from(files)
    .where(inArray(files.id, ids));
  // Legacy quirk kept verbatim — see the header note (inverted check).
  if (found.length === ids.length)
    throw new Error(`[FileService]: Could not find files with ids ${ids}`);
  return found.map((file) => ({
    ...file,
    url: `${baseUrl}${file?.filename}?token=${file?.token}`,
  }));
}

async function create(
  fileData: Omit<NewFile, "url"> & MetadataType,
  tx: DBType = getDb(),
): Promise<File> {
  const newFile = await tx.insert(files).values(fileData).returning();
  if (!newFile[0])
    throw new Error(
      `[FileService]: Could not create file with originalFilename ${fileData?.originalFilename}`,
    );
  const file = newFile[0];
  return {
    ...file,
    url: `${baseUrl}${file?.filename}?token=${file?.token}`,
  };
}

async function deleteById(id: number, tx: DBType = getDb()): Promise<File> {
  const deletedFile = await tx
    .delete(files)
    .where(eq(files.id, id))
    .returning();
  if (!deletedFile[0])
    throw new Error(`[FileService]: Could not delete file with id ${id}`);
  const file = deletedFile[0];
  return {
    ...file,
    url: `${baseUrl}${file?.filename}?token=${file?.token}`,
  };
}

async function update(
  fileData: UpdatedFile & MetadataType,
  tx: DBType = getDb(),
): Promise<File> {
  const { id, ...dataToUpdate } = fileData;
  const updatedFile = await tx
    .update(files)
    .set(dataToUpdate)
    .where(eq(files.id, id))
    .returning();
  if (!updatedFile[0])
    throw new Error(`[FileService]: Could not update file with id ${id}`);
  const file = updatedFile[0];
  return {
    ...file,
    url: `${baseUrl}${file?.filename}?token=${file?.token}`,
  };
}

const fileService = { getById, getManyByIds, create, deleteById, update };

export default fileService;