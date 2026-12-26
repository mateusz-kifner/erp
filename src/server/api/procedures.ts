import { z } from "zod";

import { db, type schemaType } from "@/server/db";
import { and, asc, ilike, not, or, sql, desc, eq } from "drizzle-orm";
import { employeeProcedure } from "./trpc";
import { createInsertSchema } from "drizzle-zod";
import idRequiredZodSchema from "@/types/idRequiredZodSchema";

export function createProcedureGetAll<T extends schemaType>(schema: T) {
  return employeeProcedure.query(async () => {
    const data = await db.select().from<T>(schema);
    return data;
  });
}

export function createProcedureGetById<T extends schemaType>(schema: T) {
  return employeeProcedure
    .input(z.number().or(z.string()))
    .query(async ({ input: id }) => {
      if (!(schema && "id" in schema)) {
        throw new Error(
          `GetById: Schema ${schema._.name} does not have property id`,
        );
      }
      const data = await db.select().from<T>(schema).where(eq(schema.id, id));
      return data[0];
    });
}

export function createProcedureDeleteById<TSchema extends schemaType>(
  schema: TSchema,
) {
  return employeeProcedure
    .input(z.number().or(z.string()))
    .mutation(async ({ input: id }) => {
      if (!(schema && "id" in schema)) {
        throw new Error(
          `DeleteById: Schema ${schema._.name} does not have property id`,
        );
      }
      const deleted = await db
        .delete(schema)
        .where(eq(schema.id, id))
        .returning();
      return deleted[0];
    });
}

export function createProcedureUpdate<TSchema extends schemaType>(
  schema: TSchema,
) {
  const zodSchema = createInsertSchema(schema).merge(idRequiredZodSchema);
  return employeeProcedure.input(zodSchema).query(async ({ input, ctx }) => {
    if (!(schema && "id" in schema && typeof input?.id === "number")) {
      throw new Error(
        `Update: Schema ${schema._.name} does not have property id`,
      );
    }
    const { id, ...dataToUpdate } = input;
    const currentUserId = ctx.session.user.id;
    const updated = await db
      .update(schema)
      .set({
        ...dataToUpdate,
        updatedById: currentUserId,
        updatedAt: new Date(),
      })
      .where(eq(schema.id, id))
      .returning();
    if (updated[0] === undefined)
      throw new Error("Update: update failed, requested object not found");
    return updated[0];
  });
}

export function createProcedureOldSearch<TSchema extends schemaType>(
  schema: TSchema,
) {
  return employeeProcedure
    .input(
      z.object({
        keys: z.array(z.string()),
        query: z.string().optional(),
        sort: z.enum(["desc", "asc"]).default("desc"),
        sortColumn: z.string().default("name"),
        excludeKey: z.string().optional(),
        excludeValue: z.string().optional(),
        currentPage: z.number().default(1),
        itemsPerPage: z.number().default(10),
      }),
    )
    .query(async ({ input }) => {
      const {
        keys,
        query,
        sort,
        sortColumn,
        excludeKey,
        excludeValue,
        currentPage,
        itemsPerPage,
      } = input;

      const queryParam = query && query.length > 0 ? `%${query}%` : undefined;

      const search = queryParam
        ? keys.map((key) =>
            ilike(schema[key as keyof typeof schema.$inferSelect], queryParam),
          )
        : [];
      const results = await db
        .select()
        .from<TSchema>(schema)
        .where(
          queryParam
            ? or(...search)
            : excludeKey && excludeValue
              ? not(
                  ilike(
                    schema[excludeKey as keyof typeof schema.$inferSelect],
                    `${excludeValue}%`,
                  ),
                )
              : undefined,
        )
        .limit(itemsPerPage)
        .offset((currentPage - 1) * itemsPerPage)
        .orderBy(
          (sort === "asc" ? asc : desc)(
            schema[sortColumn as keyof typeof schema.$inferSelect],
          ),
        );
      // console.log(results);
      const totalItems = await db
        .select({ count: sql<number>`count(*)` })
        .from<TSchema>(schema);

      return {
        results,
        totalItems: totalItems?.[0]?.count ?? 0,
      };
    });
}

export function createProcedureSimpleSearch<TSchema extends schemaType>(
  schema: TSchema,
) {
  return employeeProcedure
    .input(
      z.object({
        keys: z.array(z.string()),
        query: z.string().optional(),
        sort: z
          .union([
            z.object({
              id: z.string().default("updatedAt"),
              desc: z.boolean().default(true),
            }),
            z
              .object({
                id: z.string().default("updatedAt"),
                desc: z.boolean().default(true),
              })
              .array(),
          ])
          .default({ desc: true, id: "updatedAt" }),
        currentPage: z.number().default(1),
        itemsPerPage: z.number().default(10),
        // TODO PC12: same defect as the new tree's copy — the order list
        // passes excludeKey/excludeValue ("Szablon") through ApiList, but
        // simpleSearch never accepted them, so template orders leaked into
        // the list. The pre-refactor ApiList honored the same props against
        // `search`/oldSearch (prefix ilike). Wire them here too.
        excludeKey: z.string().optional(),
        excludeValue: z.string().optional(),
      }),
    )
    .query(async ({ input }) => {
      const {
        keys,
        query,
        sort,
        currentPage,
        itemsPerPage,
        excludeKey,
        excludeValue,
      } = input;

      const queryParam = query && query.length > 0 ? `%${query}%` : undefined;

      // TODO PC26: same defect as the new tree's copy — a filter key that is
      // not a real column resolved to schema[key] === undefined, and drizzle
      // crashed on it (HTTP 500). Measured on the settings/editable ApiEntry
      // dialog: searching "Jan" -> customer.simpleSearch 500 (the demo
      // hardcodes columns ["name"], but customers has no name column).
      // Mirror the PC10 guard below: keep only keys whose column exists.
      // When every key is invalid the search is inert (no WHERE -> all rows)
      // instead of crashing.
      const search = queryParam
        ? keys
            .filter(
              (key) =>
                schema[key as keyof typeof schema.$inferSelect] !== undefined,
            )
            .map((key) =>
              ilike(schema[key as keyof typeof schema.$inferSelect], queryParam),
            )
        : [];

      // TODO PC10: same defect as the new tree's copy — a sort id that is
      // not a real column resolved to schema[id] === undefined, and drizzle
      // renders desc(undefined) as "ORDER BY  desc" (invalid SQL -> 500).
      // Measured on the customer list: clicking the generated "fullname"
      // header blanked the list to "Brak danych". Keep only the sort entries
      // whose column exists; when none do, fall back to the default sort.
      const sortEntries = (Array.isArray(sort) ? sort : [sort]).filter(
        (v) => schema[v.id as keyof typeof schema.$inferSelect] !== undefined,
      );
      // Guard the fallback too: not every table has an updatedAt column
      // (global_properties has none), and desc(undefined) would reintroduce
      // the same invalid "ORDER BY  desc". Omit the ORDER BY there instead.
      const updatedAtColumn =
        schema["updatedAt" as keyof typeof schema.$inferSelect];
      const order =
        sortEntries.length > 0
          ? sortEntries.map((v) =>
              (v.desc ? desc : asc)(
                schema[v.id as keyof typeof schema.$inferSelect],
              ),
            )
          : updatedAtColumn !== undefined
            ? [desc(updatedAtColumn)]
            : [];
      // TODO PC12: the exclusion the order list asks for (see the input
      // above) used to be dead props. oldSearch applied it only when no
      // query was present; here it is AND-ed with the search predicate
      // instead, so a search cannot re-admit the excluded rows — the task
      // list excludes "Szablon"-named entries unconditionally, and the count
      // must keep the same predicate as the results (PC8).
      const where = and(
        queryParam ? or(...search) : undefined,
        excludeKey && excludeValue
          ? not(
              ilike(
                schema[excludeKey as keyof typeof schema.$inferSelect],
                `${excludeValue}%`,
              ),
            )
          : undefined,
      );
      const results = await db
        .select()
        .from<TSchema>(schema)
        .where(where)
        .limit(itemsPerPage)
        .offset((currentPage - 1) * itemsPerPage)
        .orderBy(...order);
      // TODO PC8: the count used to ignore the search filter, so the
      // pagination range reflected ALL rows while the table showed only
      // matches — a one-match search still offered a second (empty) page
      // (measured). Count with the same predicate as the results.
      const totalItems = await db
        .select({ count: sql<number>`count(*)` })
        .from<TSchema>(schema)
        .where(where);

      return {
        results,
        totalItems: totalItems?.[0]?.count ?? 0,
      };
    });
}
