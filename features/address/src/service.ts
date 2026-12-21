// Ported from the legacy app (src/server/api/address/service.ts).
// Same recorded deviations as the other services: lazy getDb() instead
// of an import-time db, no drizzle prepared statements.
import { getDb, type DB } from "@bluevoid/db";
import { addresses } from "./schema";
import type { Address, UpdatedAddress } from "./validator";
import { eq } from "drizzle-orm";

type DBType = DB;

async function getById(id: number) {
  const db = getDb();
  const address = await db.query.addresses.findFirst({
    where: eq(addresses.id, id),
  });
  if (!address)
    throw new Error(`[AddressService]: Could not find address with id ${id}`);
  return address;
}

async function create(
  addressData: Partial<Address>,
  tx: DBType = getDb(),
): Promise<Address> {
  const newAddress = await tx.insert(addresses).values(addressData).returning();
  if (!newAddress[0])
    throw new Error(
      `[AddressService]: Could not create address with streetName ${addressData?.streetName}`,
    );
  return newAddress[0];
}

async function deleteById(id: number, tx: DBType = getDb()) {
  const deletedAddress = await tx
    .delete(addresses)
    .where(eq(addresses.id, id))
    .returning();
  if (!deletedAddress[0])
    throw new Error(`[AddressService]: Could not delete address with id ${id}`);
  return deletedAddress[0];
}

async function update(addressData: UpdatedAddress, tx: DBType = getDb()) {
  const { id, ...dataToUpdate } = addressData;
  const updatedAddress = await tx
    .update(addresses)
    .set(dataToUpdate)
    .where(eq(addresses.id, id))
    .returning();
  if (!updatedAddress[0])
    throw new Error(`[AddressService]: Could not update address with id ${id}`);
  return updatedAddress[0];
}

const addressService = { getById, create, deleteById, update };

export default addressService;