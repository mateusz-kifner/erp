// Ported 1:1 from the legacy app
// (src/server/api/customer/service/addressRelation.ts).
// Same recorded deviations as the other services: lazy getDb(), no
// drizzle prepared statements.
import { getDb, type DB } from "@bluevoid/db";
import { customers } from "../schema";
import { eq } from "drizzle-orm";
import type { Address } from "@bluevoid/address";

type DBType = DB;

async function get(customerId: number): Promise<Address> {
  const db = getDb();
  const customer = await db.query.customers.findFirst({
    where: eq(customers.id, customerId),
    with: {
      address: true,
    },
  });
  if (!customer)
    throw new Error(
      `[CustomerService]: Could not find customer with id ${customerId}`,
    );
  if (!customer.address)
    throw new Error(
      `[CustomerService]: Could not find address relation for customer with id ${customerId}`,
    );

  return customer.address;
}

async function connect(customerId: number, addressId: number, tx: DBType = getDb()) {
  const customerToAddressRelation = await tx
    .update(customers)
    .set({
      addressId: addressId,
    })
    .where(eq(customers.id, customerId))
    .returning();

  if (!customerToAddressRelation[0])
    throw new Error(
      `[CustomerService]: Could not connect address with id ${addressId} to customer with id ${customerId}`,
    );
  return customerToAddressRelation[0].addressId;
}

async function disconnect(customerId: number, tx: DBType = getDb()) {
  const customerToAddressRelation = await tx
    .update(customers)
    .set({
      addressId: null,
    })
    .where(eq(customers.id, customerId))
    .returning();

  if (!customerToAddressRelation[0])
    throw new Error(
      `[CustomerService]: Could not disconnect address from customer with id ${customerId}`,
    );
  return customerToAddressRelation[0];
}

export default {
  get,
  set: connect,
  connect,
  disconnect,
};