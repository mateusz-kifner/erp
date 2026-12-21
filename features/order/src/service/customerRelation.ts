// Ported from the legacy app
// (src/server/api/order/service/customerRelation.ts).
//
// Recorded deviations (same as the other order services): lazy getDb()
// instead of import-time db, no drizzle prepared statements.
import { getDb, type DB } from "@bluevoid/db";
import { orders } from "../schema";
import { eq } from "drizzle-orm";
import type { Customer } from "@bluevoid/customer";

type DBType = DB;

async function get(orderId: number): Promise<Customer | null> {
  const db = getDb();
  const order = await db.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: {
      customer: true,
    },
  });
  if (!order)
    throw new Error(`[OrderService]: Could not find order with id ${orderId}`);

  return order.customer;
}

async function connect(orderId: number, customerId: number, tx: DBType = getDb()) {
  const orderToCustomerRelation = await tx
    .update(orders)
    .set({
      customerId: customerId,
    })
    .where(eq(orders.id, orderId))
    .returning();

  if (!orderToCustomerRelation[0])
    throw new Error(
      `[OrderService]: Could not connect customer with id ${customerId} to order with id ${orderId}`,
    );
  return orderToCustomerRelation[0].customerId;
}

async function disconnect(orderId: number, tx: DBType = getDb()) {
  const orderToCustomerRelation = await tx
    .update(orders)
    .set({
      customerId: null,
    })
    .where(eq(orders.id, orderId))
    .returning();

  if (!orderToCustomerRelation[0])
    throw new Error(
      `[OrderService]: Could not disconnect customer from order with id ${orderId}`,
    );
  return orderToCustomerRelation[0];
}

export default {
  get,
  set: connect,
  connect,
  disconnect,
};