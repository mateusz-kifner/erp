// Ported from the legacy app
// (src/server/api/order/service/addressRelation.ts).
//
// Recorded deviations (same as the other order services): lazy getDb()
// instead of import-time db, no drizzle prepared statements.
import { getDb, type DB } from "@bluevoid/db";
import { orders } from "../schema";
import { eq } from "drizzle-orm";
import type { Address } from "@bluevoid/address";

type DBType = DB;

async function get(orderId: number): Promise<Address | null> {
  const db = getDb();
  const order = await db.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: {
      address: true,
    },
  });
  if (!order)
    throw new Error(`[OrderService]: Could not find order with id ${orderId}`);

  return order.address;
}

async function connect(orderId: number, addressId: number, tx: DBType = getDb()) {
  const orderToAddressRelation = await tx
    .update(orders)
    .set({
      addressId: addressId,
    })
    .where(eq(orders.id, orderId))
    .returning();

  if (!orderToAddressRelation[0])
    throw new Error(
      `[OrderService]: Could not connect address with id ${addressId} to order with id ${orderId}`,
    );
  return orderToAddressRelation[0].addressId;
}

async function disconnect(orderId: number, tx: DBType = getDb()) {
  const orderToAddressRelation = await tx
    .update(orders)
    .set({
      addressId: null,
    })
    .where(eq(orders.id, orderId))
    .returning();

  if (!orderToAddressRelation[0])
    throw new Error(
      `[OrderService]: Could not disconnect address from order with id ${orderId}`,
    );
  return orderToAddressRelation[0];
}

export default {
  get,
  set: connect,
  connect,
  disconnect,
};