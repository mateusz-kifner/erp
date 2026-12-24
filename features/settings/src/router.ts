// Ported from the legacy app (src/server/api/settings/router.ts) —
// ONLY the mail-credential management procedures.
//
// Ownership decision (stage D): the legacy `settings` router held the
// email-credentials management procedures over @bluevoid/email's
// tables/service (the legacy email router even carried a TODO to split
// them out). The settings PAGES are a later stage (settings group), but
// the credentials table/service/validators live with email and the
// email feature is unusable without a write path, so these three
// procedures port now, verbatim, under the legacy mount name. The
// later settings stage extends this router with the rest of the
// settings domain.
//
// NOT ported: the `randomNumber` procedure — a tRPC SUBSCRIPTION
// (setInterval + observable). Step 2 ships no WebSocket code (TODO.md);
// it is a demo stub anyway. Recorded here so the settings stage does not
// mistake it for an oversight.
import { getDb } from "@bluevoid/db";
import { email_credentials_to_users } from "@bluevoid/email/schema";
import { insertEmailCredentialZodSchema } from "@bluevoid/email/validator";
import { employeeProcedure, router } from "@bluevoid/trpc";
import { emailCredentialService, toPublicEmailCredential } from "@bluevoid/email";

import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

export const settingsRouter = router({
  getAllMailCredentials: employeeProcedure.query(async ({ ctx }) => {
    const currentUserId = ctx.session.user.id;
    const db = getDb();
    const result = await db.query.users.findFirst({
      where: (users, { eq }) => eq(users.id, currentUserId),
      with: { emailCredentials: { with: { emailCredentials: true } } },
    });
    // §3.5 security fix (step 6.4 S2): strip the IMAP password before
    // it reaches the browser (derived hasPassword replaces it), same
    // serializer as email.getAllConfigs.
    return result?.emailCredentials.map((v) =>
      toPublicEmailCredential(v.emailCredentials),
    );
  }),

  createMailCredential: employeeProcedure
    .input(insertEmailCredentialZodSchema)
    .mutation(async ({ ctx, input: emailCredentialData }) => {
      const currentUserId = ctx.session.user.id;
      const EmailCredential = await emailCredentialService.create({
        ...emailCredentialData,
        createdById: currentUserId,
        updatedById: currentUserId,
      });

      const db = getDb();
      await db.insert(email_credentials_to_users).values({
        userId: currentUserId,
        emailCredentialsId: EmailCredential.id,
      });
      return EmailCredential;
    }),

  deleteMailCredential: employeeProcedure
    .input(z.number())
    .mutation(async ({ ctx, input: id }) => {
      const currentUserId = ctx.session.user.id;
      const db = getDb();
      const result = await db.query.users.findFirst({
        where: (users, { eq }) => eq(users.id, currentUserId),
        with: { emailCredentials: true },
      });

      const found = result?.emailCredentials.findIndex(
        (credential) => credential.emailCredentialsId === id,
      );
      if (found === undefined) {
        throw new TRPCError({
          code: "FORBIDDEN",
          message: "You don't have permissions to delete this credential",
        });
      }
      await db
        .delete(email_credentials_to_users)
        .where(eq(email_credentials_to_users.emailCredentialsId, id));

      return await emailCredentialService.deleteById(id);
    }),
});