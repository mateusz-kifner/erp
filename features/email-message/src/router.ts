// Ported from the legacy app
// (src/server/api/email-message/router.ts).
// `createTRPCRouter` -> the shared `router` from @bluevoid/trpc; the
// search factories moved from src/server/api/procedures.ts to
// @bluevoid/trpc. Auth gating (employeeProcedure) unchanged. The legacy
// commented-out `getFullById` stub is kept verbatim.
//
// Step 6.4 stage S2 (docs/step6-email-modernization-plan.md §9 row S2)
// mounts the DB-backed inbox read API here as `list`, `getMessage`,
// `folderCounts` and `search` (kickoff seam instruction: the new
// procedures live on the email-message router surface — the plan's
// `email.*` shorthand names the capability, this row's Touches column
// names this router+service). All four are employeeProcedure-gated and
// scoped to the caller's assigned credentials (see ./service.ts).
import { email_messages } from "./schema";
import {
  updateEmailMessageZodSchema,
  insertEmailMessageZodSchema,
  listEmailMessagesZodSchema,
  searchEmailMessagesZodSchema,
} from "./validator";
import {
  createProcedureOldSearch,
  createProcedureSimpleSearch,
  employeeProcedure,
  router,
} from "@bluevoid/trpc";
import emailMessageService from "./service";
import { z } from "zod";

export const emailMessageRouter = router({
  // getFullById: employeeProcedure
  //   .input(z.number())
  //   .query(async ({ input: id }) => await emailMessageService.getFullById(id)),

  getById: employeeProcedure
    .input(z.number())
    .query(async ({ input: id }) => await emailMessageService.getById(id)),

  getManyByIds: employeeProcedure
    .input(z.number().array())
    .query(
      async ({ input: ids }) => await emailMessageService.getManyByIds(ids),
    ),

  create: employeeProcedure
    .input(insertEmailMessageZodSchema)
    .mutation(async ({ input: emailMessageData, ctx }) => {
      const currentUserId = ctx.session.user.id;
      return await emailMessageService.create({
        ...emailMessageData,
        createdById: currentUserId,
        updatedById: currentUserId,
      });
    }),

  deleteById: employeeProcedure
    .input(z.number())
    .mutation(
      async ({ input: id }) => await emailMessageService.deleteById(id),
    ),

  update: employeeProcedure
    .input(updateEmailMessageZodSchema)
    .mutation(async ({ input: emailMessageData, ctx }) => {
      const currentUserId = ctx.session.user.id;

      return await emailMessageService.update({
        ...emailMessageData,
        updatedById: currentUserId,
        updatedAt: new Date(),
      });
    }),

  oldSearch: createProcedureOldSearch(email_messages),
  simpleSearch: createProcedureSimpleSearch(email_messages),

  // -------------------------------------------------------------------------
  // Step 6.4 S2 — inbox read API (DB-backed; no IMAP, no sync).
  // Each procedure first resolves the caller's accessible mailbox users
  // (credential assignments) and hands them to the service, which
  // scopes every query by email_messages.client_user.
  // -------------------------------------------------------------------------

  list: employeeProcedure
    .input(listEmailMessagesZodSchema)
    .query(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.listMessages({
        clientUsers,
        mailbox: input.mailbox,
        seen: input.seen,
        starred: input.starred,
        query: input.query,
        limit: input.limit,
        cursor: input.cursor,
      });
    }),

  getMessage: employeeProcedure
    .input(z.object({ id: z.number().int() }))
    .query(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.getMessageWithAttachments(
        input.id,
        clientUsers,
      );
    }),

  folderCounts: employeeProcedure.query(async ({ ctx }) => {
    const clientUsers =
      await emailMessageService.getAccessibleClientUsers(
        ctx.session.user.id,
      );
    return await emailMessageService.getFolderCounts(clientUsers);
  }),

  // Search: required query, mailbox OPTIONAL (unset = all folders —
  // no "INBOX" default here, unlike list).
  search: employeeProcedure
    .input(searchEmailMessagesZodSchema)
    .query(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.listMessages({
        clientUsers,
        mailbox: input.mailbox,
        seen: input.seen,
        starred: input.starred,
        query: input.query,
        limit: input.limit,
        cursor: input.cursor,
      });
    }),
});