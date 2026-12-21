// Ported from the legacy app
// (src/server/api/customer/service/index.ts).
// Same recorded deviations as the other services: lazy getDb() instead
// of an import-time db, no drizzle prepared statements.
import { getDb, type DB } from "@bluevoid/db";
import { addresses } from "@bluevoid/address/schema";
import { customers } from "../schema";
import type {
  Customer,
  CustomerWithRelations,
  UpdatedCustomer,
} from "../validator";
import { eq } from "drizzle-orm";
import { addressService as addressServices } from "@bluevoid/address";
import type { MetadataType } from "@bluevoid/trpc";
import _ from "lodash";
import addressRelation from "./addressRelation";
import type { Address } from "@bluevoid/address";

type DBType = DB;

async function getFullById(id: number) {
  const db = getDb();
  const customer = await db.query.customers.findFirst({
    where: eq(customers.id, id),
    with: {
      address: true,
    },
  });
  if (!customer)
    throw new Error(`[CustomerService]: Could not find customer with id ${id}`);
  return customer;
}

async function getById(id: number): Promise<Customer> {
  const db = getDb();
  const customer = await db.query.customers.findFirst({
    where: eq(customers.id, id),
  });
  if (!customer)
    throw new Error(`[CustomerService]: Could not find customer with id ${id}`);
  return customer;
}

async function create(
  customerData: Partial<CustomerWithRelations & MetadataType>,
  tx: DBType = getDb(),
): Promise<Customer> {
  const { address, ...simpleCustomerData } = customerData;
  let newAddress: Address;
  try {
    newAddress = await addressServices.create(_.omit(address, "id") ?? {}, tx);
  } catch (e) {
    console.log(e);
    throw new Error(
      `[CustomerService]: Could not create customer with username ${customerData?.username}, address could not be created`,
    );
  }
  const newCustomer = await tx
    .insert(customers)
    .values({ ...simpleCustomerData, addressId: newAddress.id })
    .returning();
  if (!newCustomer[0])
    throw new Error(
      `[CustomerService]: Could not create customer with username ${customerData?.username}`,
    );
  return newCustomer[0];
}

async function deleteById(id: number, tx: DBType = getDb()): Promise<Customer> {
  const customer = await getById(id);
  if (!customer) {
    throw new Error(`[CustomerService]: Customer with id ${id} not found`);
  }
  if (!customer.addressId) {
    throw new Error(
      `[CustomerService]: Customer with id ${id} doesn't have an associated address, this should never happen`,
    );
  }
  // delete customer by cascade
  const deletedAddress = await tx
    .delete(addresses)
    .where(eq(addresses.id, customer.addressId))
    .returning();
  if (!deletedAddress[0])
    throw new Error(
      `[CustomerService]: Could not delete customer with id ${id}, associated address could not be deleted`,
    );
  return customer;
}

async function update(
  customerData: UpdatedCustomer & MetadataType,
  tx: DBType = getDb(),
): Promise<Customer> {
  const { id, ...dataToUpdate } = customerData;
  const updatedCustomer = await tx
    .update(customers)
    .set(dataToUpdate)
    .where(eq(customers.id, id))
    .returning();
  if (!updatedCustomer[0])
    throw new Error(`[CustomerService]: Could not update customer with id ${id}`);
  return updatedCustomer[0];
}

const customerService = {
  getFullById,
  getById,
  create,
  deleteById,
  update,
  addressRelation,
};

export default customerService;