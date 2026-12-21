// Ported from the legacy app (src/server/api/spreadsheet/service.ts).
// Same recorded deviations as the other services: lazy getDb() instead
// of an import-time db, no drizzle prepared statements.
//
// NOTE: `getManyByIds` keeps a LEGACY BUG verbatim — legacy throws when
// the found count EQUALS the requested count (inverted comparison, the
// opposite of the product service). Nothing in the ported pages calls
// it; it stays faithful until the spreadsheet UI stage decides.
import { getDb, type DB } from "@bluevoid/db";
import { spreadsheets } from "./schema";
import { eq, inArray } from "drizzle-orm";
import type { Spreadsheet, UpdatedSpreadsheet } from "./validator";
import type { MetadataType } from "@bluevoid/trpc";

type DBType = DB;

async function getById(id: number): Promise<Spreadsheet> {
  const db = getDb();
  const spreadsheet = await db.query.spreadsheets.findFirst({
    where: eq(spreadsheets.id, id),
  });
  if (!spreadsheet)
    throw new Error(
      `[SpreadsheetService]: Could not find spreadsheet with id ${id}`,
    );
  return spreadsheet;
}

async function getManyByIds(ids: number[]): Promise<Spreadsheet[]> {
  const db = getDb();
  const found = await db
    .select()
    .from(spreadsheets)
    .where(inArray(spreadsheets.id, ids));
  // faithful legacy inversion bug, kept verbatim: legacy throws when the
  // found count EQUALS the requested count (the opposite of the product
  // service's check). Nothing in the ported pages calls getManyByIds.
  if (found.length === ids.length)
    throw new Error(
      `[SpreadsheetService]: Could not find spreadsheets with ids ${ids}`,
    );
  return found;
}

async function create(
  spreadsheetData: Partial<Spreadsheet>,
  tx: DBType = getDb(),
) {
  const newSpreadsheet = await tx
    .insert(spreadsheets)
    .values(spreadsheetData)
    .returning();
  if (newSpreadsheet[0] === undefined)
    throw new Error(
      `[SpreadsheetService]: Could not create spreadsheet with name ${spreadsheetData?.name}`,
    );
  return newSpreadsheet[0];
}

async function createMany(
  spreadsheetData: Partial<Spreadsheet>[],
  tx: DBType = getDb(),
) {
  const newSpreadsheet = await tx
    .insert(spreadsheets)
    .values(spreadsheetData)
    .returning();
  if (newSpreadsheet.length !== spreadsheetData.length)
    throw new Error(
      `[SpreadsheetService]: Could not create spreadsheets, created ${newSpreadsheet?.length} expected ${spreadsheetData?.length}`,
    );
  return newSpreadsheet;
}

async function deleteById(id: number, tx: DBType = getDb()): Promise<Spreadsheet> {
  const deletedSpreadSheet = await tx
    .delete(spreadsheets)
    .where(eq(spreadsheets.id, id))
    .returning();
  if (!deletedSpreadSheet[0])
    throw new Error(
      `[SpreadsheetService]: Could not delete spreadsheet with id ${id}`,
    );
  return deletedSpreadSheet[0];
}

async function deleteManyByIds(
  ids: number[],
  tx: DBType = getDb(),
): Promise<Spreadsheet[]> {
  const deletedSpreadSheet = await tx
    .delete(spreadsheets)
    .where(inArray(spreadsheets.id, ids))
    .returning();
  if (deletedSpreadSheet.length !== ids.length)
    throw new Error(
      `[SpreadsheetService]: Could not delete spreadsheets with ids ${ids}`,
    );
  return deletedSpreadSheet;
}

async function update(
  spreadsheetData: UpdatedSpreadsheet & MetadataType,
  tx: DBType = getDb(),
): Promise<Spreadsheet> {
  const { id, ...dataToUpdate } = spreadsheetData;
  const updatedSpreadsheet = await tx
    .update(spreadsheets)
    .set(dataToUpdate)
    .where(eq(spreadsheets.id, id))
    .returning();
  if (updatedSpreadsheet[0] === undefined)
    throw new Error(
      `[SpreadsheetService]: Could not update spreadsheet with id ${id}`,
    );
  return updatedSpreadsheet[0];
}

const spreadsheetService = {
  getById,
  getManyByIds,
  create,
  createMany,
  deleteById,
  deleteManyByIds,
  update,
};

export default spreadsheetService;