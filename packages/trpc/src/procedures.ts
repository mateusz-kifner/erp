import { z } from "zod";
import { createInsertSchema } from "drizzle-zod";
import { and, asc, ilike, not, or, sql, desc, eq } from "drizzle-orm";

import { getDb, type schema } from "@bluevoid/db";
import type { DB } from "@bluevoid/db";

import { employeeProcedure } from "./trpc";
import { idRequiredZodSchema } from "./types";

/**
 * Generic procedure factories shared by the feature routers.
 * Faithful port of the legacy `src/server/api/procedures.ts`.
 *
 * Deviations from legacy (recorded decisions):
 * - `db` became `getDb()` — the new db client is lazy (no import-time
 *   connection), so every factory resolves the client per call.
 * - The legacy `schemaType` (union of every table in the schema
 *   aggregate, derived from `keyof typeof db.query`) is reproduced here
 *   from the `@bluevoid/db` client's relational query type — the schema
 *   namespace also exports relations, so `keyof typeof schema` alone
 *   would not be tables-only like legacy's.
 * - drizzle-orm 0.45's builder generics cannot resolve a GENERIC table
 *   parameter (their conditional return types need the concrete table),
 *   so the drizzle call sites cast the table through `any` exactly like
 *   legacy's looser 0.32 generics allowed. The zod input schemas —
 *   what clients actually depend on for typing — are unaffected.
 */

type ExtractStringLiterals<T> = T extends `${string}` ? T : never;

/** Legacy `schemaNames` — every table name in the schema aggregate. */
export type SchemaTableNames = ExtractStringLiterals<keyof DB["query"]>;

/** Legacy `schemaType` — the union of all mounted tables. */
export type SchemaTable = (typeof schema)[SchemaTableNames];

type ColumnMap<TSchema> = TSchema extends {
  [column: string]: unknown;
}
  ? Record<string, unknown>
  : never;

const column = <TSchema>(schema: TSchema, key: string) =>
  (schema as ColumnMap<TSchema>)[key] as any;

export function createProcedureGetAll<TSchema extends SchemaTable>(
  schema: TSchema,
) {
  return employeeProcedure.query(async () => {
    const db = getDb();
    const data = await db.select().from(schema as any);
    return data;
  });
}

export function createProcedureGetById<TSchema extends SchemaTable>(
  schema: TSchema,
) {
  return employeeProcedure
    .input(z.number().or(z.string()))
    .query(async ({ input: id }) => {
      if (!(schema && "id" in schema)) {
        throw new Error(
          `GetById: Schema ${schema._?.name} does not have property id`,
        );
      }
      const db = getDb();
      const data = await db
        .select()
        .from(schema as any)
        .where(eq(column(schema, "id"), id as any));
      return data[0];
    });
}

export function createProcedureDeleteById<TSchema extends SchemaTable>(
  schema: TSchema,
) {
  return employeeProcedure
    .input(z.number().or(z.string()))
    .mutation(async ({ input: id }) => {
      if (!(schema && "id" in schema)) {
        throw new Error(
          `DeleteById: Schema ${schema._?.name} does not have property id`,
        );
      }
      const db = getDb();
      const deleted = await db
        .delete(schema as any)
        .where(eq(column(schema, "id"), id as any))
        .returning();
      return deleted[0];
    });
}

export function createProcedureUpdate<TSchema extends SchemaTable>(
  schema: TSchema,
) {
  const zodSchema = createInsertSchema(schema as any).merge(
    idRequiredZodSchema,
  );
  return employeeProcedure.input(zodSchema).query(async ({ input, ctx }) => {
    if (!(schema && "id" in schema && typeof input?.id === "number")) {
      throw new Error(
        `Update: Schema ${schema._?.name} does not have property id`,
      );
    }
    const { id, ...dataToUpdate } = input as { id: number } & Record<
      string,
      unknown
    >;
    const currentUserId = ctx.session.user.id;
    const db = getDb();
    const updated = await db
      .update(schema as any)
      .set({
        ...dataToUpdate,
        updatedById: currentUserId,
        updatedAt: new Date(),
      })
      .where(eq(column(schema, "id"), id as any))
      .returning();
    if (updated[0] === undefined)
      throw new Error("Update: update failed, requested object not found");
    return updated[0];
  });
}

export function createProcedureOldSearch<TSchema extends SchemaTable>(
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
        ? keys.map((key) => ilike(column(schema, key), queryParam))
        : [];
      const db = getDb();
      const results = await db
        .select()
        .from(schema as any)
        .where(
          queryParam
            ? or(...search)
            : excludeKey && excludeValue
              ? not(ilike(column(schema, excludeKey), `${excludeValue}%`))
              : undefined,
        )
        .limit(itemsPerPage)
        .offset((currentPage - 1) * itemsPerPage)
        .orderBy((sort === "asc" ? asc : desc)(column(schema, sortColumn)));

      const totalItems = await db
        .select({ count: sql<number>`count(*)` })
        .from(schema as any);

      return {
        results,
        totalItems: totalItems?.[0]?.count ?? 0,
      };
    });
}

export function createProcedureSimpleSearch<TSchema extends SchemaTable>(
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
        // TODO PC12: the order list passes excludeKey/excludeValue ("Szablon")
        // through ApiList, but simpleSearch never accepted them, so template
        // orders leaked into the list (measured: "Szablon: zamówienie masowe"
        // among the rows). The pre-refactor ApiList honored the same props
        // against `search`/oldSearch (prefix ilike). Wire them here too.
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

      // TODO PC26: a filter key that is not a real column of the table
      // resolved to column(schema, key) === undefined, and drizzle crashed
      // on it -> HTTP 500. Measured on the settings/editable page: the
      // ApiEntry dialog's search box (hardcoded filterKeys ["name"]) hit
      // customer.simpleSearch with "Jan" -> 500, because customers has no
      // name column. Mirror the PC10 guard below for the sort path: keep
      // only keys whose column exists. When every key is invalid the search
      // is inert (or() over an empty list -> undefined -> no WHERE -> all
      // rows) instead of crashing; every production caller passes real
      // columns, so their behavior is unchanged.
      const search = queryParam
        ? keys
            .filter((key) => column(schema, key) !== undefined)
            .map((key) => ilike(column(schema, key), queryParam))
        : [];

      // TODO PC10: a sort id that is not a real column of the table
      // resolved to column(schema, id) === undefined, and drizzle renders
      // desc(undefined) as "ORDER BY  desc" — invalid SQL -> HTTP 500.
      // Measured on the customer list: clicking the generated "fullname"
      // header (customSortActions was meant to map it to firstname/lastname
      // but ApiList never wired it up) blanked the whole list to
      // "Brak danych". Keep only the sort entries whose column exists; when
      // none do, fall back to the default sort instead of crashing.
      const sortEntries = (Array.isArray(sort) ? sort : [sort]).filter(
        (v) => column(schema, v.id) !== undefined,
      );
      // The fallback is the app's default sort (updatedAt desc), but guard it
      // too: not every table has an updatedAt column (global_properties has
      // none — see that page's port notes), and desc(undefined) would
      // reintroduce the same invalid "ORDER BY  desc". Omit the ORDER BY
      // there instead (drizzle skips an empty orderBy array).
      const updatedAtColumn = column(schema, "updatedAt");
      const order =
        sortEntries.length > 0
          ? sortEntries.map((v) => (v.desc ? desc : asc)(column(schema, v.id)))
          : updatedAtColumn !== undefined
            ? [desc(updatedAtColumn)]
            : [];
      // TODO PC12: the exclusion the order list asks for (see the input above)
      // used to be dead props. oldSearch applied it only when no query was
      // present; here it is AND-ed with the search predicate instead, so a
      // search cannot re-admit the excluded rows — the task list excludes
      // "Szablon"-named entries unconditionally, and the count must keep the
      // same predicate as the results (PC8).
      const where = and(
        queryParam ? or(...search) : undefined,
        excludeKey && excludeValue
          ? not(ilike(column(schema, excludeKey), `${excludeValue}%`))
          : undefined,
      );
      const db = getDb();
      const results = await db
        .select()
        .from(schema as any)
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
        .from(schema as any)
        .where(where);

      return {
        results,
        totalItems: totalItems?.[0]?.count ?? 0,
      };
    });
}