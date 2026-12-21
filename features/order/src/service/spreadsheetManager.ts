// Ported from the legacy app
// (src/server/api/order/service/spreadsheetManager.ts).
//
// Recorded deviations (same as the other order services): lazy getDb()
// instead of import-time db, no drizzle prepared statements.
//
// Legacy quirk kept verbatim: `addOrDelete` collects the existing
// spreadsheet rows' ORDER IDs (not their row ids) into
// `spreadsheetRelationIds`, so its delete-diff is computed against the
// wrong column. The legacy order page never calls this path (updates are
// single-field; spreadsheet tabs are created/deleted through the
// spreadsheet router directly), so the bug stays latent here exactly as
// it was latent there.
import { getDb, type DB } from "@bluevoid/db";
import { spreadsheets } from "@bluevoid/spreadsheet/schema";
import { eq } from "drizzle-orm";
import { spreadsheetService } from "@bluevoid/spreadsheet";
import type { Spreadsheet } from "@bluevoid/spreadsheet";

type DBType = DB;

async function getAll(orderId: number): Promise<Spreadsheet[]> {
  const db = getDb();
  // (legacy named this local `spreadsheets`, shadowing the imported
  // table — renamed so the `where` clause still sees the table)
  const relatedSpreadsheets = await db.query.spreadsheets.findMany({
    where: eq(spreadsheets.orderId, orderId),
  });
  if (relatedSpreadsheets === undefined)
    throw new Error(
      `[OrderService]: Could not find spreadsheet relation for order with id ${orderId}`,
    );

  return relatedSpreadsheets;
}

async function deleteAllRelated(orderId: number, tx: DBType = getDb()) {
  return await tx
    .delete(spreadsheets)
    .where(eq(spreadsheets.orderId, orderId))
    .returning();
}

async function addOrDelete(
  orderId: number,
  spreadsheetIds: (number | null)[],
  userId?: string,
  tx: DBType = getDb(),
): Promise<number[]> {
  const spreadsheetRelationsRaw = await tx
    .select()
    .from(spreadsheets)
    .where(eq(spreadsheets.orderId, orderId));
  const spreadsheetRelationIds = spreadsheetRelationsRaw.map((v) => v.orderId);
  const finalIds: number[] = spreadsheetIds.filter(
    (v): v is number => v !== null,
  );

  const toBeDeleted = spreadsheetRelationIds.filter(
    (id): id is number => id !== null && !spreadsheetIds.includes(id),
  );
  if (toBeDeleted.length > 0) {
    await spreadsheetService.deleteManyByIds(toBeDeleted, tx);
  }
  const toBeCreated = spreadsheetIds.filter((id) => id === null);
  if (toBeCreated.length > 0) {
    const created = await spreadsheetService.createMany(
      toBeCreated.map(() => ({
        orderId,
        createdById: userId,
        updatedById: userId,
      })),
      tx,
    );
    finalIds.push(...created.map((v) => v.id));
  }

  return finalIds;
}

export default {
  getAll,
  addOrDelete,
  deleteAllRelated,
};