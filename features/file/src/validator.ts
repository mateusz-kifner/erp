// Ported 1:1 from the legacy app (src/server/api/file/validator.ts).
// The order router/service validate files attached to orders through
// `insertFileZodSchema` and the `File` type (which carries the public
// `url`); the upload router/service land in the file-domain stage.
import { files } from "./schema";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import { idRequiredZodSchema, type Merge } from "@bluevoid/trpc";

export const selectFileZodSchema = createSelectSchema(files).merge(
  z.object({ url: z.string() }),
);
export const insertFileZodSchema = createInsertSchema(files).omit({
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
});

export const updateFileZodSchema =
  insertFileZodSchema.merge(idRequiredZodSchema);

export type File = Merge<typeof files.$inferSelect, { url: string }>;
export type NewFile = Merge<
  z.infer<typeof insertFileZodSchema>,
  { url: string }
>;

export type UpdatedFile = z.infer<typeof updateFileZodSchema>;