// Ported from the legacy app
// (src/server/api/global-property/service.ts).
// Same recorded deviations as the other services: lazy getDb(), no
// drizzle prepared statements.
import { getDb, type DB } from "@bluevoid/db";
import { global_properties } from "./schema";
import { eq } from "drizzle-orm";
import type { MetadataType } from "@bluevoid/trpc";
import type {
  GlobalProperties,
  NewGlobalProperties,
  UpdateGlobalProperties,
} from "./validator";

type DBType = DB;

async function getById(id: number): Promise<GlobalProperties> {
  const db = getDb();
  const globalProperty = await db.query.global_properties.findFirst({
    where: eq(global_properties.id, id),
  });
  if (!globalProperty)
    throw new Error(
      `[GlobalPropertyService]: Could not find global property with id ${id}`,
    );
  return globalProperty;
}

async function create(
  globalPropertyData: NewGlobalProperties,
  tx: DBType = getDb(),
): Promise<GlobalProperties> {
  const newGlobalProperty = await tx
    .insert(global_properties)
    .values(globalPropertyData)
    .returning();
  if (newGlobalProperty[0] === undefined)
    throw new Error(
      `[GlobalPropertyService]: Could not create global property with name ${globalPropertyData?.name}`,
    );
  return newGlobalProperty[0];
}

async function deleteById(
  id: number,
  tx: DBType = getDb(),
): Promise<GlobalProperties> {
  const deletedGlobalProperty = await tx
    .delete(global_properties)
    .where(eq(global_properties.id, id))
    .returning();
  if (!deletedGlobalProperty[0])
    throw new Error(
      `[GlobalPropertyService]: Could not delete global property with id ${id}`,
    );
  return deletedGlobalProperty[0];
}

async function update(
  globalPropertyData: UpdateGlobalProperties & MetadataType,
  tx: DBType = getDb(),
): Promise<GlobalProperties> {
  const { id, ...dataToUpdate } = globalPropertyData;
  const updatedGlobalProperty = await tx
    .update(global_properties)
    .set(dataToUpdate)
    .where(eq(global_properties.id, id))
    .returning();
  if (updatedGlobalProperty[0] === undefined)
    throw new Error(
      `[GlobalPropertyService]: Could not update global property with id ${id}`,
    );
  return updatedGlobalProperty[0];
}

const globalPropertyService = { getById, create, deleteById, update };

export default globalPropertyService;