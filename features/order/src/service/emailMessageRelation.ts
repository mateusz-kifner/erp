// Ported from the legacy app
// (src/server/api/order/service/emailMessageRelation.ts).
//
// Recorded deviations (same as the other order services): lazy getDb()
// instead of import-time db, no drizzle prepared statements.
//
// Legacy quirk kept verbatim: connectMany/disconnectMany THROW on an
// empty id list, so `set` throws whenever one side of the diff is empty.
// The legacy order page never hits this (single-field updates only;
// creation sends no relations).
import { getDb, type DB } from "@bluevoid/db";
import { orders_to_email_messages } from "../schema";
import { and, eq, inArray } from "drizzle-orm";
import { orders } from "../schema";
import type { EmailMessage } from "@bluevoid/email-message";

type DBType = DB;

async function getAll(orderId: number): Promise<EmailMessage[]> {
  const db = getDb();
  const order = await db.query.orders.findFirst({
    where: eq(orders.id, orderId),
    with: {
      emails: { with: { emailMessages: true } },
    },
  });
  if (!order)
    throw new Error(`[OrderService]: Could not find order with id ${orderId}`);
  if (order.emails === undefined)
    throw new Error(
      `[OrderService]: Could not find email relation for order with id ${orderId}`,
    );

  return order.emails.map((v) => v.emailMessages);
}

async function connect(
  orderId: number,
  emailMessageId: number,
  tx: DBType = getDb(),
) {
  const orderToEmailMessageRelation = await tx
    .insert(orders_to_email_messages)
    .values({ orderId, emailMessageId })
    .returning();
  if (!orderToEmailMessageRelation[0])
    throw new Error(
      `[OrderService]: Could not connect email message with id ${emailMessageId} to order with id ${orderId}`,
    );
  return orderToEmailMessageRelation[0];
}

async function connectMany(
  orderId: number,
  emailMessageIds: number[],
  tx: DBType = getDb(),
) {
  if (emailMessageIds.length === 0)
    throw new Error(
      `[OrderService]: Could not connect email_messages with ids ${emailMessageIds} to order with id ${orderId}`,
    );
  const orderToEmailMessageRelation = await tx
    .insert(orders_to_email_messages)
    .values(
      emailMessageIds.map((emailMessageId) => ({ orderId, emailMessageId })),
    )
    .returning();
  if (orderToEmailMessageRelation.length !== emailMessageIds.length)
    throw new Error(
      `[OrderService]: Could not connect email_messages with ids ${emailMessageIds} to order with id ${orderId}`,
    );
  return orderToEmailMessageRelation;
}

async function disconnect(
  orderId: number,
  emailMessageId: number,
  tx: DBType = getDb(),
) {
  const orderToEmailMessageRelation = await tx
    .delete(orders_to_email_messages)
    .where(
      and(
        eq(orders_to_email_messages.orderId, orderId),
        eq(orders_to_email_messages.emailMessageId, emailMessageId),
      ),
    )
    .returning();
  if (!orderToEmailMessageRelation[0])
    throw new Error(
      `[OrderService]: Could not disconnect email message with id ${emailMessageId} to order with id ${orderId}`,
    );
  return orderToEmailMessageRelation[0];
}

async function disconnectMany(
  orderId: number,
  emailMessageIds: number[],
  tx: DBType = getDb(),
) {
  if (emailMessageIds.length === 0)
    throw new Error(
      `[OrderService]: Could not disconnect email messages with ids ${emailMessageIds} to order with id ${orderId}`,
    );

  const orderToEmailMessageRelation = await tx
    .delete(orders_to_email_messages)
    .where(
      and(
        eq(orders_to_email_messages.orderId, orderId),
        inArray(orders_to_email_messages.emailMessageId, emailMessageIds),
      ),
    )
    .returning();
  if (orderToEmailMessageRelation.length !== emailMessageIds.length)
    throw new Error(
      `[OrderService]: Could not disconnect email messages with ids ${emailMessageIds} to order with id ${orderId}`,
    );
  return orderToEmailMessageRelation;
}

async function disconnectAll(orderId: number, tx: DBType = getDb()) {
  return await tx
    .delete(orders_to_email_messages)
    .where(eq(orders_to_email_messages.orderId, orderId))
    .returning();
}

async function set(
  orderId: number,
  emailMessageIds: number[],
  tx: DBType = getDb(),
) {
  const emailMessageRelationsRaw = await tx
    .select()
    .from(orders_to_email_messages)
    .where(eq(orders_to_email_messages.orderId, orderId));
  const emailMessageRelationIds = emailMessageRelationsRaw.map(
    (v) => v.emailMessageId,
  );

  const toBeDisconnected = emailMessageRelationIds.filter(
    (id) => !emailMessageIds.includes(id),
  );
  await disconnectMany(orderId, toBeDisconnected);

  const toBeConnected = emailMessageIds.filter(
    (id) => !emailMessageRelationIds.includes(id),
  );
  await connectMany(orderId, toBeConnected);

  return emailMessageIds;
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