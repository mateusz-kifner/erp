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
//
// Step 6.4 stage S3 (same §7 table, row S3) adds the flag mutations —
// `setSeen`, `setStarred` and `bulkAction` (seen/unseen/star/unstar/
// trash/move) — on this same surface, with the best-effort IMAP
// STORE/MOVE counterpart injected through ./serverOps.ts.
//
// Step 6.4 stage S4 (same §7 table, row S4) adds the folder lifecycle —
// `moveMessage`, `restore` and `permanentDelete` — on the same surface
// and seam (S4 extends the seam with `deleteMessages`; the delegate
// provisions special-use destination folders best-effort).
//
// Step 6.4 stage S5 (same §7 table, row S5) adds the threading read API
// — `thread` (the sibling query over thread_key) and `listThreads`
// (the thread-grouped list: latest member + count per conversation).
// Pure DB queries over the S1/S2 thread columns; no seam involvement.
//
// Step 6.4 stage S7 (same §7 table, row S7) adds the draft lifecycle —
// `saveDraft` (the upsert behind compose + autosave), `listDrafts` (the
// Drafts-folder list) and `discardDraft` (the delete; also the send
// pipeline's consumption op — features/email's send calls it after the
// Sent row persists). Pure DB rows (mailbox='Drafts', §3.2 DB-only); no
// seam involvement, no Message-ID until send assigns one.
import { email_messages } from "./schema";
import {
  updateEmailMessageZodSchema,
  insertEmailMessageZodSchema,
  listEmailMessagesZodSchema,
  searchEmailMessagesZodSchema,
  setSeenZodSchema,
  setStarredZodSchema,
  bulkActionZodSchema,
  moveMessageZodSchema,
  restoreZodSchema,
  permanentDeleteZodSchema,
  threadZodSchema,
  listThreadsZodSchema,
  saveDraftZodSchema,
  listDraftsZodSchema,
  discardDraftZodSchema,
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

  // -------------------------------------------------------------------------
  // Step 6.4 S3 — flags + bulk actions (plan §9 row S3: the `email.*`
  // shorthand mounts here, same seam as S2). DB mutation is the
  // contract; the best-effort IMAP STORE/MOVE counterpart rides the
  // serverOps seam (./serverOps.ts — registered by the email feature at
  // the root router; failures never fail the mutation). The trash/move
  // ops here are the §3.2 mailbox update + MOVE; the folder lifecycle
  // (moveMessage/permanentDelete/restore) is S4.
  // -------------------------------------------------------------------------

  setSeen: employeeProcedure
    .input(setSeenZodSchema)
    .mutation(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.setSeen(
        input.id,
        input.seen,
        clientUsers,
      );
    }),

  setStarred: employeeProcedure
    .input(setStarredZodSchema)
    .mutation(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.setStarred(
        input.id,
        input.starred,
        clientUsers,
      );
    }),

  bulkAction: employeeProcedure
    .input(bulkActionZodSchema)
    .mutation(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.bulkAction(
        input.ids,
        input.op,
        clientUsers,
        "mailbox" in input ? input.mailbox : undefined,
      );
    }),

  // -------------------------------------------------------------------------
  // Step 6.4 S4 — folder lifecycle (plan §7 row S4): the dedicated
  // moveMessage/restore/permanentDelete procedures on the same surface
  // and seam as S3. Moves provision special-use server folders
  // best-effort (the delegate's job — @bluevoid/email server-ops);
  // permanent delete purges DB rows + join rows (FK order) and fires
  // the best-effort IMAP DELETE+EXPUNGE counterpart.
  // -------------------------------------------------------------------------

  moveMessage: employeeProcedure
    .input(moveMessageZodSchema)
    .mutation(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.moveMessage(
        input.id,
        input.mailbox,
        clientUsers,
      );
    }),

  restore: employeeProcedure
    .input(restoreZodSchema)
    .mutation(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.restore(input.id, clientUsers);
    }),

  permanentDelete: employeeProcedure
    .input(permanentDeleteZodSchema)
    .mutation(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.permanentDelete(
        input.ids,
        clientUsers,
      );
    }),

  // -------------------------------------------------------------------------
  // Step 6.4 S5 — threading (plan §7 row S5: the `email.thread(key)`
  // sibling query + the thread-grouped list "latest + count"). Read-only
  // queries over the S1/S2 thread columns (threading.ts's key rule —
  // S5 inherits it); same employeeProcedure gate + credential scoping as
  // every other procedure here.
  // -------------------------------------------------------------------------

  thread: employeeProcedure
    .input(threadZodSchema)
    .query(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.getThread(input.key, clientUsers);
    }),

  // The plan names no shorthand for the grouped list; `listThreads` is
  // the naming decision (recorded in the S5 commit + stage report).
  // Input vocabulary IS the flat list's (listThreadsZodSchema aliases
  // listEmailMessagesZodSchema).
  listThreads: employeeProcedure
    .input(listThreadsZodSchema)
    .query(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.listThreadSummaries({
        clientUsers,
        mailbox: input.mailbox,
        seen: input.seen,
        starred: input.starred,
        query: input.query,
        limit: input.limit,
        cursor: input.cursor,
      });
    }),

  // -------------------------------------------------------------------------
  // Step 6.4 S7 — drafts (plan §7 row S7: `email.saveDraft` (upsert by
  // id, mailbox='Drafts'), `email.listDrafts`, `email.discardDraft`;
  // §4.4 autosave/restore/send-consumes-draft; §3.2 DB-only drafts).
  // Pure DB rows — no serverOps seam (drafts never exist on an IMAP
  // server in v1). The send pipeline consumes a draft on success by
  // calling emailMessageService.discardDraft (features/email ./send.ts).
  // -------------------------------------------------------------------------

  saveDraft: employeeProcedure
    .input(saveDraftZodSchema)
    .mutation(async ({ ctx, input }) =>
      emailMessageService.saveDraft({
        currentUserId: ctx.session.user.id,
        ...input,
      }),
    ),

  listDrafts: employeeProcedure
    .input(listDraftsZodSchema)
    .query(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.listDrafts({
        currentUserId: ctx.session.user.id,
        clientUsers,
        credentialId: input.credentialId,
        limit: input.limit,
        cursor: input.cursor,
      });
    }),

  discardDraft: employeeProcedure
    .input(discardDraftZodSchema)
    .mutation(async ({ ctx, input }) => {
      const clientUsers =
        await emailMessageService.getAccessibleClientUsers(
          ctx.session.user.id,
        );
      return await emailMessageService.discardDraft(input.id, clientUsers);
    }),
});