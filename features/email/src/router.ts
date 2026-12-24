// Ported from the legacy app (src/server/api/email/router.ts).
//
// The legacy file carried `// TODO: divide this into 2 routers email and
// email credentials`. The port keeps the legacy shape (one `email`
// router): the credentials MANAGEMENT procedures (getAllMailCredentials /
// createMailCredential / deleteMailCredential) live in the legacy
// `settings` router and are ported there verbatim (features/settings),
// while the credentials table/service/validators stay here with email —
// exactly where the legacy placed them.
//
// Recorded deviation (stage D): the per-procedure "look up the current
// user's IMAP credentials + build an ImapFlow client" block was repeated
// verbatim six times; it is extracted into `getImapAuth()` /
// `createImapClient()` below. Behavior is identical (same queries, same
// NOT_FOUND error, same client options, same per-call client lifecycle —
// every IMAPService function connects/logouts its own client).
import { getDb } from "@bluevoid/db";
import { users } from "@bluevoid/user/schema";
import { employeeProcedure, router } from "@bluevoid/trpc";

import IMAPService from "./imap";
import { toPublicEmailCredential } from "./serializer";

import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import Logger from "js-logger";
import { z } from "zod";
import type { EmailCredential } from "./validator";

async function getImapAuth(currentUserId: string, credentialId: number) {
  const db = getDb();
  const result = await db.query.users.findFirst({
    where: eq(users.id, currentUserId),
    with: { emailCredentials: { with: { emailCredentials: true } } },
  });

  const auth = result?.emailCredentials
    .map((val) => val.emailCredentials)
    .find((auth) => auth.id === credentialId && auth.protocol === "imap");

  if (auth === undefined)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "emailCredentials not found",
    });

  return auth;
}

function createImapClient(auth: EmailCredential) {
  return new ImapFlow({
    host: auth.host ?? "",
    port: auth.port ?? 993,
    auth: {
      user: auth.user ?? "",
      pass: auth.password ?? "",
    },
    secure: auth.secure ?? true,
    logger: Logger,
  });
}

export const emailRouter = router({
  getAllConfigs: employeeProcedure.query(async ({ ctx }) => {
    const currentUserId = ctx.session.user.id;
    const db = getDb();
    const result = await db.query.users.findFirst({
      where: eq(users.id, currentUserId),
      with: { emailCredentials: { with: { emailCredentials: true } } },
    });

    if (result === undefined || result?.emailCredentials.length === 0)
      return [];
    // §3.5 security fix (step 6.4 S2): the legacy app returned the raw
    // rows and leaked the IMAP password to the browser; strip it here
    // (derived hasPassword replaces it).
    return result.emailCredentials.map((v) =>
      toPublicEmailCredential(v.emailCredentials),
    );
  }),

  getFolders: employeeProcedure
    .input(z.number())
    .query(async ({ ctx, input }) => {
      const currentUserId = ctx.session.user.id;
      const auth = await getImapAuth(currentUserId, input);

      const client = createImapClient(auth);
      return await IMAPService.fetchFolders(client);
    }),

  getFolderTree: employeeProcedure
    .input(z.number())
    .query(async ({ ctx, input }) => {
      const currentUserId = ctx.session.user.id;
      const auth = await getImapAuth(currentUserId, input);

      const client = createImapClient(auth);
      return await IMAPService.fetchFolderTree(client);
    }),

  getAll: employeeProcedure
    .input(
      z.object({
        mailbox: z.string().default("INBOX"),
        emailClientId: z.number(),
        take: z.number(),
        skip: z.number(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { mailbox, emailClientId, take, skip } = input;
      const currentUserId = ctx.session.user.id;
      const auth = await getImapAuth(currentUserId, emailClientId);

      const client = createImapClient(auth);
      return await IMAPService.fetchEmails(client, mailbox, take, skip);
    }),

  getByUid: employeeProcedure
    .input(
      z.object({
        mailbox: z.string().default("INBOX"),
        emailClientId: z.number(),
        emailId: z.number(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { mailbox, emailClientId, emailId } = input;
      const currentUserId = ctx.session.user.id;
      const auth = await getImapAuth(currentUserId, emailClientId);

      const client = createImapClient(auth);
      // const mail = await fetchEmailByUid(client, emailId.toString(), mailbox);
      const mail = await IMAPService.downloadEmailByUid(
        client,
        emailId.toString(),
        mailbox,
      );
      return mail;
    }),

  downloadByUid: employeeProcedure
    .input(
      z.object({
        mailbox: z.string().default("INBOX"),
        emailClientId: z.number(),
        emailId: z.number(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { mailbox, emailClientId, emailId } = input;
      const currentUserId = ctx.session.user.id;
      const auth = await getImapAuth(currentUserId, emailClientId);

      const client = createImapClient(auth);
      const mail = await IMAPService.transferEmailToDbByUId(
        client,
        emailId.toString(),
        mailbox,
      );
      return mail;
    }),

  oldSearch: employeeProcedure
    .input(
      z.object({
        mailbox: z.string().default("INBOX"),
        emailClientId: z.number(),
        query: z.string(),
        take: z.number().optional(),
        skip: z.number().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const { mailbox, emailClientId, query, take } = input;
      const currentUserId = ctx.session.user.id;
      const auth = await getImapAuth(currentUserId, emailClientId);

      const client = createImapClient(auth);
      return await IMAPService.emailSearch(
        client,
        mailbox,
        query,
        take,
        //  skip
      );
    }),
});