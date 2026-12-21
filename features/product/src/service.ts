// Ported from the legacy app (src/server/api/product/service.ts).
//
// Recorded deviations:
// - The legacy module compiled drizzle PREPARED STATEMENTS at import
//   time (`db.query.products.findFirst(...).prepare(...)`); the new db
//   client is lazy (getDb() per call), so the queries run directly.
//   Functionally identical — prepared statements were a perf detail.
import { getDb, type DB } from "@bluevoid/db";
import { products } from "./schema";
import { eq, inArray } from "drizzle-orm";
import type { Product, UpdatedProduct } from "./validator";
import type { MetadataType } from "@bluevoid/trpc";
import { orders_to_products } from "@bluevoid/order/schema";

type DBType = DB;

async function getById(id: number): Promise<Product> {
  const db = getDb();
  const product = await db.query.products.findFirst({
    where: eq(products.id, id),
  });
  if (!product)
    throw new Error(`[ProductService]: Could not find product with id ${id}`);
  return product;
}

async function getManyByIds(ids: number[]): Promise<Product[]> {
  const db = getDb();
  const found = await db
    .select()
    .from(products)
    .where(inArray(products.id, ids));
  if (found.length !== ids.length)
    throw new Error(
      `[ProductService]: Could not find products with ids ${ids}`,
    );
  return found;
}

async function create(
  productData: Partial<Product>,
  tx: DBType = getDb(),
): Promise<Product> {
  const newProduct = await tx.insert(products).values(productData).returning();
  if (!newProduct[0])
    throw new Error(
      `[ProductService]: Could not create product with name ${productData?.name}`,
    );
  return newProduct[0];
}

async function deleteById(id: number, tx: DBType = getDb()): Promise<Product> {
  await tx
    .delete(orders_to_products)
    .where(eq(orders_to_products.productId, id));
  const deletedProduct = await tx
    .delete(products)
    .where(eq(products.id, id))
    .returning();
  if (!deletedProduct[0])
    throw new Error(`[ProductService]: Could not delete product with id ${id}`);
  return deletedProduct[0];
}

async function update(
  productData: UpdatedProduct & MetadataType,
  tx: DBType = getDb(),
): Promise<Product> {
  const { id, ...dataToUpdate } = productData;
  const updatedProduct = await tx
    .update(products)
    .set(dataToUpdate)
    .where(eq(products.id, id))
    .returning();
  if (!updatedProduct[0])
    throw new Error(`[ProductService]: Could not update product with id ${id}`);
  return updatedProduct[0];
}

const productService = { getById, getManyByIds, create, deleteById, update };

export default productService;