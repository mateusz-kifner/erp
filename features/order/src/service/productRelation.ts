// Ported from the legacy app
// (src/server/api/order/service/productRelation.ts).
//
// Recorded deviations (same as the other order services): lazy getDb()
// instead of import-time db, no drizzle prepared statements.
//
// Legacy quirks kept verbatim:
// - connectMany/disconnectMany THROW on an empty id list, so `set`
//   throws whenever one side of the diff is empty (e.g. setting products
//   on a brand-new order throws via disconnectMany([])). The legacy order
//   page never hits this — it updates single fields only ({ id, key }),
//   so `set` is only ever called with non-empty, changed lists.
import { getDb, type DB } from "@bluevoid/db";
import { orders, orders_to_products } from "../schema";
import { and, eq, inArray } from "drizzle-orm";
import type { Product } from "@bluevoid/product";

type DBType = DB;

async function getAll(orderId: number): Promise<Product[]> {
  const db = getDb();
  const order = await db.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: {
      products: { with: { products: true } },
    },
  });
  if (!order)
    throw new Error(`[OrderService]: Could not find order with id ${orderId}`);
  if (order.products === undefined)
    throw new Error(
      `[OrderService]: Could not find product relation for order with id ${orderId}`,
    );

  return order.products.map((v) => v.products);
}

async function connect(orderId: number, productId: number, tx: DBType = getDb()) {
  const orderToProductRelation = await tx
    .insert(orders_to_products)
    .values({ orderId, productId })
    .returning();
  if (!orderToProductRelation[0])
    throw new Error(
      `[OrderService]: Could not connect product with id ${productId} to order with id ${orderId}`,
    );
  return orderToProductRelation[0];
}

async function connectMany(
  orderId: number,
  productIds: number[],
  tx: DBType = getDb(),
) {
  if (productIds.length === 0)
    throw new Error(
      `[OrderService]: Could not connect products with ids ${productIds} to order with id ${orderId}`,
    );
  const orderToProductRelation = await tx
    .insert(orders_to_products)
    .values(productIds.map((productId) => ({ orderId, productId })))
    .returning();
  if (orderToProductRelation.length !== productIds.length)
    throw new Error(
      `[OrderService]: Could not connect products with ids ${productIds} to order with id ${orderId}`,
    );
  return orderToProductRelation;
}

async function disconnect(orderId: number, productId: number, tx: DBType = getDb()) {
  const orderToProductRelation = await tx
    .delete(orders_to_products)
    .where(
      and(
        eq(orders_to_products.orderId, orderId),
        eq(orders_to_products.productId, productId),
      ),
    )
    .returning();
  if (!orderToProductRelation[0])
    throw new Error(
      `[OrderService]: Could not disconnect product with id ${productId} to order with id ${orderId}`,
    );
  return orderToProductRelation[0];
}

async function disconnectMany(
  orderId: number,
  productIds: number[],
  tx: DBType = getDb(),
) {
  if (productIds.length === 0)
    throw new Error(
      `[OrderService]: Could not disconnect products with ids ${productIds} to order with id ${orderId}`,
    );

  const orderToProductRelation = await tx
    .delete(orders_to_products)
    .where(
      and(
        eq(orders_to_products.orderId, orderId),
        inArray(orders_to_products.productId, productIds),
      ),
    )
    .returning();
  if (orderToProductRelation.length !== productIds.length)
    throw new Error(
      `[OrderService]: Could not disconnect products with ids ${productIds} to order with id ${orderId}`,
    );
  return orderToProductRelation;
}

async function disconnectAll(orderId: number, tx: DBType = getDb()) {
  return await tx
    .delete(orders_to_products)
    .where(eq(orders_to_products.orderId, orderId))
    .returning();
}

async function set(orderId: number, productIds: number[], tx: DBType = getDb()) {
  const productRelationsRaw = await tx
    .select()
    .from(orders_to_products)
    .where(eq(orders_to_products.orderId, orderId));
  const productRelationIds = productRelationsRaw.map((v) => v.productId);

  const toBeDisconnected = productRelationIds.filter(
    (id) => !productIds.includes(id),
  );
  await disconnectMany(orderId, toBeDisconnected);

  const toBeConnected = productIds.filter(
    (id) => !productRelationIds.includes(id),
  );
  await connectMany(orderId, toBeConnected);

  return productIds;
}

export default {
  getAll,
  set,
  connect,
  connectMany,
  disconnect,
  disconnectMany,
  disconnectAll,
};