// Ported from the legacy app
// (src/server/api/order/service/fileRelation.ts).
//
// Recorded deviations (same as the other order services): lazy getDb()
// instead of import-time db, no drizzle prepared statements.
//
// Legacy quirk kept verbatim: connectMany/disconnectMany THROW on an
// empty id list, so `set` throws whenever one side of the diff is empty.
// The legacy order page never hits this (single-field updates only;
// creation sends no relations).
import { getDb, type DB } from "@bluevoid/db";
import { orders, orders_to_files } from "../schema";
import { and, eq, inArray } from "drizzle-orm";
import type { File } from "@bluevoid/file";
import { baseUrl } from "@bluevoid/file";

type DBType = DB;

async function getAll(orderId: number): Promise<File[]> {
  const db = getDb();
  const order = await db.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: {
      files: { with: { files: true } },
    },
  });
  if (!order)
    throw new Error(`[OrderService]: Could not find order with id ${orderId}`);
  if (order.files === undefined)
    throw new Error(
      `[OrderService]: Could not find file relation for order with id ${orderId}`,
    );

  return order.files.map((v) => ({
    ...v.files,
    url: `${baseUrl}${v.files?.filename}?token=${v.files?.token}`,
  }));
}

async function connect(orderId: number, fileId: number, tx: DBType = getDb()) {
  const orderToFileRelation = await tx
    .insert(orders_to_files)
    .values({ orderId, fileId })
    .returning();
  if (!orderToFileRelation[0])
    throw new Error(
      `[OrderService]: Could not connect file with id ${fileId} to order with id ${orderId}`,
    );
  return orderToFileRelation[0];
}

async function connectMany(
  orderId: number,
  fileIds: number[],
  tx: DBType = getDb(),
) {
  if (fileIds.length === 0)
    throw new Error(
      `[OrderService]: Could not connect files with ids ${fileIds} to order with id ${orderId}`,
    );
  const orderToFileRelation = await tx
    .insert(orders_to_files)
    .values(fileIds.map((fileId) => ({ orderId, fileId })))
    .returning();
  if (orderToFileRelation.length !== fileIds.length)
    throw new Error(
      `[OrderService]: Could not connect files with ids ${fileIds} to order with id ${orderId}`,
    );
  return orderToFileRelation;
}

async function disconnect(orderId: number, fileId: number, tx: DBType = getDb()) {
  const orderToFileRelation = await tx
    .delete(orders_to_files)
    .where(
      and(
        eq(orders_to_files.orderId, orderId),
        eq(orders_to_files.fileId, fileId),
      ),
    )
    .returning();
  if (!orderToFileRelation[0])
    throw new Error(
      `[OrderService]: Could not disconnect file with id ${fileId} to order with id ${orderId}`,
    );
  return orderToFileRelation[0];
}

async function disconnectMany(
  orderId: number,
  fileIds: number[],
  tx: DBType = getDb(),
) {
  if (fileIds.length === 0)
    throw new Error(
      `[OrderService]: Could not disconnect files with ids ${fileIds} to order with id ${orderId}`,
    );

  const orderToFileRelation = await tx
    .delete(orders_to_files)
    .where(
      and(
        eq(orders_to_files.orderId, orderId),
        inArray(orders_to_files.fileId, fileIds),
      ),
    )
    .returning();
  if (orderToFileRelation.length !== fileIds.length)
    throw new Error(
      `[OrderService]: Could not disconnect files with ids ${fileIds} to order with id ${orderId}`,
    );
  return orderToFileRelation;
}

async function disconnectAll(orderId: number, tx: DBType = getDb()) {
  return await tx
    .delete(orders_to_files)
    .where(eq(orders_to_files.orderId, orderId))
    .returning();
}

async function set(orderId: number, fileIds: number[], tx: DBType = getDb()) {
  const fileRelationsRaw = await tx
    .select()
    .from(orders_to_files)
    .where(eq(orders_to_files.orderId, orderId));
  const fileRelationIds = fileRelationsRaw.map((v) => v.fileId);

  const toBeDisconnected = fileRelationIds.filter(
    (id) => !fileIds.includes(id),
  );
  await disconnectMany(orderId, toBeDisconnected);

  const toBeConnected = fileIds.filter((id) => !fileRelationIds.includes(id));
  await connectMany(orderId, toBeConnected);

  return fileIds;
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