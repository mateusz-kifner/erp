// Ported from the legacy app (src/server/api/file/router.ts).
// `createTRPCRouter` -> the shared `router` from @bluevoid/trpc; the
// search factories moved from src/server/api/procedures.ts to
// @bluevoid/trpc (stage B). Auth gating (employeeProcedure) unchanged.
//
// The upload/download HTTP surface (legacy src/pages/api/upload.ts and
// src/pages/api/files/[fileName].ts) is NOT a tRPC router — those are
// TanStack Start server routes in apps/web/src/routes/api/, backed by
// @bluevoid/file's uploadFiles service and the files table directly
// (stage E).
//
// Legacy quirk kept: `getManyByIds` throws when all ids are found (the
// inverted condition lives in the service — recorded there).
import { z } from "zod";
import { files } from "./schema";
import { updateFileZodSchema } from "./validator";
import {
  createProcedureOldSearch,
  createProcedureSimpleSearch,
  employeeProcedure,
  router,
} from "@bluevoid/trpc";
import fileService from "./service";

export const fileRouter = router({
  getById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => await fileService.getById(id)),

  getManyByIds: employeeProcedure
    .input(z.number().array())
    .query(async ({ input: ids }) => await fileService.getManyByIds(ids)),

  deleteById: employeeProcedure
    .input(z.number())
    .mutation(async ({ input: id }) => fileService.deleteById(id)),

  update: employeeProcedure
    .input(updateFileZodSchema)
    .mutation(async ({ input: fileData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await fileService.update({
        ...fileData,
        updatedById: currentUserId,
        updatedAt: new Date(),
      });
    }),

  oldSearch: createProcedureOldSearch(files),
  simpleSearch: createProcedureSimpleSearch(files),
});