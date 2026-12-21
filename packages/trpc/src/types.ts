import { z } from "zod";

/**
 * Shared server-side primitives the feature routers/services need.
 * Legacy homes: src/types/idRequiredZodSchema.ts, src/types/MetadataType.ts,
 * src/types/Merge.ts.
 */

/** Legacy `idRequiredZodSchema` — the `id` half of every update schema. */
export const idRequiredZodSchema = z.object({ id: z.number() });

/** Legacy `MetadataType` — the audit columns services stamp on writes. */
export type MetadataType = {
  createdAt?: Date;
  createdById?: string;
  updatedAt?: Date;
  updatedById?: string;
};

/** Legacy `Merge<A, B>` — union types with B winning on conflicts. */
export type Merge<A, B> = {
  [K in keyof A | keyof B]: K extends keyof A & keyof B
    ? A[K] | B[K]
    : K extends keyof B
      ? B[K]
      : K extends keyof A
        ? A[K]
        : never;
};