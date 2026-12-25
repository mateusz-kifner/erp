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
//
// Step 6.4 stage S6 (docs/step6-email-modernization-plan.md §7 row S6)
// adds the SEND pipeline — the `send` mutation mounts HERE (this router,
// per the plan's S6 Touches column): sending is a credential/transport
// concern (this feature owns the credentials + the SMTP layer), unlike
// the S2–S5 message-store procedures on emailMessageRouter. See
// ./send.ts for the pipeline and ./smtp.ts for the transport.
//
// Step 6.4 stage S10 (same §7 table, row S10) adds the live-events
// surface — the `email.events.subscribe` SSE subscription (./events.ts,
// mounted below as `events`) and the engine seam wiring: `sync` now
// passes the fan-out registry (./registry.ts) as the engine's onEvent,
// the mount point S9's handoff reserved ("registry mounts on onEvent").
//
// Step 6.4 stage S11 (§7 row S11) adds the Google OAuth backend wiring:
// `createImapClient` became async and speaks XOAUTH2 for oauth2
// credentials (the §5.2 imapflow `auth.accessToken` path — imapflow
// 1.0.164 runs AUTHENTICATE XOAUTH2 when given an access token, §1.4),
// resolving the token through the S6 access-provider seam (production
// registers the decrypting `getAccessToken` over `email_oauth_tokens`
// from apps/web/src/server/router.ts); and the flag-gated
// `email.google.status` procedure mounts below as `google`
// (./oauth/procedures.ts — §5.1 gate 3).
import { getDb } from "@bluevoid/db";
import { users } from "@bluevoid/user/schema";
import { employeeProcedure, router } from "@bluevoid/trpc";

import IMAPService from "./imap";
import { syncMailbox, SYNC_CONNECT_TIMEOUT_MS } from "./imap/sync";
import { googleOauthRouter } from "./oauth/procedures";
import { sendComposedEmail } from "./send";
import { toPublicEmailCredential } from "./serializer";
import { emailSyncStates } from "./schema";
import { emailEventsRouter } from "./events";
import { emailEventHub } from "./registry";
import { getSmtpAccessTokenProvider } from "./smtp";

import { TRPCError } from "@trpc/server";
import { and, eq } from "drizzle-orm";
import { ImapFlow } from "imapflow";
import Logger from "js-logger";
import { z } from "zod";
import {
  sendEmailZodSchema,
  syncMailboxZodSchema,
  type EmailCredential,
} from "./validator";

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

/**
 * The per-call IMAP client factory (the legacy per-call lifecycle —
 * every IMAPService function connects/logouts its own client).
 *
 * S11 (plan §5.2/§5.3 step 3): oauth2 credentials speak XOAUTH2 —
 * imapflow 1.0.164 runs `AUTHENTICATE XOAUTH2` when `auth.accessToken`
 * is set (§1.4, verified in the dist; the wire proof in
 * ./oauth/xoauth2.test.ts). The token resolves through the S6
 * access-provider seam (the same provider the SMTP transport and the
 * Sent APPEND consume — S6's handoff: "used for BOTH"): with no
 * provider registered (the flag-off wiring posture) or no token, the
 * factory fails LOUD with PRECONDITION_FAILED — never a silent
 * empty-password login (the S6 design rule). Password credentials keep
 * the byte-identical legacy shape.
 *
 * Async since S11 (the token resolution); every caller is an async
 * procedure handler. Exported for the XOAUTH2 wire test.
 */
export async function createImapClient(
  auth: EmailCredential,
  timeouts?: { connectionTimeout?: number; greetingTimeout?: number },
) {
  const options = {
    host: auth.host ?? "",
    port: auth.port ?? 993,
    secure: auth.secure ?? true,
    logger: Logger,
    // S9: the sync procedure bounds its connect phase (no socket
    // timeout — see ./imap/sync.ts); every legacy caller keeps the
    // unbounded shape.
    ...timeouts,
  };

  if (auth.authType === "oauth2") {
    const provider = getSmtpAccessTokenProvider();
    if (!provider) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message:
          "Google OAuth is not enabled on this server — no access-token provider is registered",
      });
    }
    const accessToken = await provider(auth.id);
    if (!accessToken) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `No Google access token for ${auth.user ?? "credential"} — reconnect the Google account in settings`,
      });
    }
    return new ImapFlow({
      ...options,
      auth: { user: auth.user ?? "", accessToken },
    });
  }

  return new ImapFlow({
    ...options,
    auth: { user: auth.user ?? "", pass: auth.password ?? "" },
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

      const client = await createImapClient(auth);
      return await IMAPService.fetchFolders(client);
    }),

  getFolderTree: employeeProcedure
    .input(z.number())
    .query(async ({ ctx, input }) => {
      const currentUserId = ctx.session.user.id;
      const auth = await getImapAuth(currentUserId, input);

      const client = await createImapClient(auth);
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

      const client = await createImapClient(auth);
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

      const client = await createImapClient(auth);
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

      const client = await createImapClient(auth);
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

      const client = await createImapClient(auth);
      return await IMAPService.emailSearch(
        client,
        mailbox,
        query,
        take,
        //  skip
      );
    }),

  // -------------------------------------------------------------------------
  // Step 6.4 S6 — the send pipeline (plan §7 row S6). The plan's
  // shorthand is `email.send`; the pipeline itself lives in ./send.ts
  // (authorize the credential => thread headers per the S5 handoff rule
  // => SMTP send => Sent-row insert => best-effort IMAP APPEND).
  // employeeProcedure-gated like every other procedure here.
  // -------------------------------------------------------------------------

  send: employeeProcedure
    .input(sendEmailZodSchema)
    .mutation(async ({ ctx, input }) =>
      sendComposedEmail({ currentUserId: ctx.session.user.id, ...input }),
    ),

  // -------------------------------------------------------------------------
  // Step 6.4 S9 — the sync engine surface (plan §6.1/§6.2, §7 row S9).
  // `sync` pulls one mailbox of one credential into the database store
  // (the engine lives in ./imap/sync.ts — state transitions, mutex,
  // event seam all there); `syncStatus` reads the stored state row the
  // §6.2 client-driven interval and the S14 sync indicator poll. Both
  // scope the credential through getImapAuth (NOT_FOUND for
  // foreign/unknown ids — the S2 existence-hiding rule). Operational
  // sync failures do NOT throw: the outcome carries status='error' +
  // the message for the UI's retry card (§4.5/§6.2).
  // -------------------------------------------------------------------------

  sync: employeeProcedure
    .input(syncMailboxZodSchema)
    .mutation(async ({ ctx, input }) => {
      const auth = await getImapAuth(ctx.session.user.id, input.credentialId);

      const client = await createImapClient(auth, {
        connectionTimeout: SYNC_CONNECT_TIMEOUT_MS,
        greetingTimeout: SYNC_CONNECT_TIMEOUT_MS,
      });
      return syncMailbox(client, input.credentialId, input.mailbox, {
        // S10: the engine's event seam mounts the SSE fan-out registry
        // (S9's handoff: "registry mounts on onEvent"). Fire-and-forget
        // by design — `publish` is serialized and best-effort (delivery
        // problems are logged inside the hub, never thrown), so a sync
        // run can never fail on delivery, and the emit order reaches
        // subscribers in run order.
        onEvent: (event) => {
          void emailEventHub.publish(event);
        },
      });
    }),

  syncStatus: employeeProcedure
    .input(syncMailboxZodSchema)
    .query(async ({ ctx, input }) => {
      // Scope check only — the row itself holds no secrets (the
      // credential is resolved + assignment-checked above).
      await getImapAuth(ctx.session.user.id, input.credentialId);

      const db = getDb();
      const [row] = await db
        .select()
        .from(emailSyncStates)
        .where(
          and(
            eq(emailSyncStates.emailCredentialsId, input.credentialId),
            eq(emailSyncStates.mailbox, input.mailbox),
          ),
        )
        .limit(1);
      // null = never synced (the engine upserts the row on first sync).
      return row ?? null;
    }),

  // -------------------------------------------------------------------------
  // Step 6.4 S11 — the Google OAuth surface (plan §5.1 gate 3, §7 row
  // S11 "flag-gated procedures"). `google.status` reports one assigned
  // credential's connection state for the settings UI (S15) — flag-gated
  // (FORBIDDEN when the wiring is off, before any DB work) and scoped
  // through the caller's assignments (NOT_FOUND for foreign/unknown ids,
  // the S2 existence-hiding rule). The procedure lives in
  // ./oauth/procedures.ts; the token store it reads selects `expiresAt`
  // only — no token material exists in any browser-facing payload.
  // -------------------------------------------------------------------------

  google: googleOauthRouter,

  // -------------------------------------------------------------------------
  // Step 6.4 S10 — the live-events surface (plan §6.2 "SSE push", §7
  // row S10). `events.subscribe` is the SSE firehose over the step-4
  // transport: new-mail events (tracked, Last-Event-ID resume) + the
  // engine's sync progress/status events, fanned out through
  // ./registry.ts from the `sync` mutation's onEvent seam above. The
  // subscription generator + replay query live in ./events.ts (the
  // plan's Touches column names this file split).
  // -------------------------------------------------------------------------

  events: emailEventsRouter,
});