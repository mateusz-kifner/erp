// Step 6.4 stage S11 (docs/step6-email-modernization-plan.md §5.3/§5.4,
// §3.4): the `email_oauth_tokens` store — encrypted upsert, the mutex'd
// `getAccessToken` the IMAP/SMTP XOAUTH2 paths consume, and the connect
// flow's credential upsert.
//
// §5.3 step 3 (runtime use): `getAccessToken(credentialId)` returns the
// stored token while `expiresAt - 60 s` is in the future, else refreshes
// (refresh_token grant) and persists the rotated pair — serialized per
// credential by an in-process promise mutex (the S9 sync-mutex pattern:
// a second caller JOINS the running promise, so an expiring token is
// refreshed exactly once under concurrent IMAP/SMTP/sync callers).
//
// §5.4 (storage): the access/refresh tokens persist ONLY as the
// `v1.<iv>.<tag>.<ciphertext>` envelopes (./crypto.ts) — the plaintext
// never persists and never leaves the server. The table is unreachable
// by every router query (the structural non-leak, §3.5 precedent); the
// one browser-facing surface (email.google.status) selects `expiresAt`
// only — never a token column.
//
// Failure posture (recorded): a decryption failure (BETTER_AUTH_SECRET
// rotation — the plan records "rotating BETTER_AUTH_SECRET invalidates
// tokens, acceptable: re-obtainable by one consent click") and a failed
// refresh both log loudly and yield null — the consumers (the S6 seam /
// createImapClient) map null to the actionable PRECONDITION_FAILED
// "reconnect the Google account" denial, never to a silent fallback.
//
// The flag gate runs BEFORE any DB work and any network: with the
// wiring off, `getAccessToken` throws the typed GoogleOAuthDisabledError
// and `completeGoogleConnect` returns its `disabled` reason — zero
// Google network calls are possible (§5.5).
import { getDb } from "@bluevoid/db";
import { users } from "@bluevoid/user/schema";
import { TRPCError } from "@trpc/server";
import { asc, eq } from "drizzle-orm";
import Logger from "js-logger";

import {
  email_credentials,
  email_credentials_to_users,
  emailOauthTokens,
} from "../schema";
import { decryptToken, encryptToken } from "./crypto";
import {
  exchangeAuthorizationCode,
  GoogleOAuthDisabledError,
  isGoogleOAuthEnabled,
  refreshGoogleToken,
  statesMatch,
  type GoogleTokenResponse,
} from "./google";

/**
 * The refresh margin (§5.3 step 3, literal): "while `expiresAt - 60 s`
 * is in the future" — refresh a minute before expiry so a token is never
 * handed out stale.
 */
export const TOKEN_REFRESH_MARGIN_MS = 60_000;

// ---------------------------------------------------------------------------
// Storage (§5.4)
// ---------------------------------------------------------------------------

/** The plaintext token pair to persist (encrypted here, never before). */
export interface OauthTokenPair {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
}

/**
 * Upsert the credential's token row — the unique index on
 * `email_credentials_id` (§3.4) is the conflict target. Both tokens are
 * stored as §5.4 envelopes; the plaintext exists only in this call's
 * arguments.
 */
export async function storeOauthTokens(
  credentialId: number,
  tokens: OauthTokenPair,
): Promise<void> {
  const db = getDb();
  await db
    .insert(emailOauthTokens)
    .values({
      emailCredentialsId: credentialId,
      accessToken: encryptToken(tokens.accessToken),
      refreshToken: tokens.refreshToken
        ? encryptToken(tokens.refreshToken)
        : null,
      expiresAt: tokens.expiresAt,
    })
    .onConflictDoUpdate({
      target: emailOauthTokens.emailCredentialsId,
      set: {
        accessToken: encryptToken(tokens.accessToken),
        refreshToken: tokens.refreshToken
          ? encryptToken(tokens.refreshToken)
          : null,
        expiresAt: tokens.expiresAt,
        updatedAt: new Date(),
      },
    });
}

/** The stored (encrypted) token row, or undefined — server-internal. */
async function findTokenRow(credentialId: number) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(emailOauthTokens)
    .where(eq(emailOauthTokens.emailCredentialsId, credentialId))
    .limit(1);
  return row;
}

/**
 * Decrypt the stored access token; a failure (key rotation, corruption)
 * logs loudly and yields null — the consumers deny with the actionable
 * "reconnect" message (recorded above). Never throws for token material
 * reasons.
 */
function safeDecryptAccessToken(
  envelope: string,
  credentialId: number,
): string | null {
  try {
    return decryptToken(envelope);
  } catch (error) {
    Logger.error(
      `[email-oauth] stored access token for credential ${credentialId} could not be decrypted (BETTER_AUTH_SECRET rotated or data corrupted) — reconnect the Google account:`,
      error,
    );
    return null;
  }
}

// ---------------------------------------------------------------------------
// getAccessToken — the §5.3 step 3 runtime resolver (the S6 seam's
// production implementation; registered from apps/web/src/server/router.ts)
// ---------------------------------------------------------------------------

/** The per-credential in-flight resolvers (the S9 mutex pattern). */
const runningTokenResolutions = new Map<number, Promise<string | null>>();

/**
 * The current access token for one credential, or null when the
 * credential has no (usable) stored token. Refreshes through Google when
 * the stored token is within {@link TOKEN_REFRESH_MARGIN_MS} of expiry
 * and persists the rotated pair. Serialized per credential: concurrent
 * callers JOIN the running resolution (one refresh per expiry, however
 * many IMAP/SMTP/sync callers race).
 *
 * Throws {@link GoogleOAuthDisabledError} when the flag gate is off —
 * BEFORE the mutex and before any DB/network work (§5.5 zero-network).
 */
export async function getAccessToken(
  credentialId: number,
): Promise<string | null> {
  if (!isGoogleOAuthEnabled()) {
    // Loud typed denial — never a silent empty-token login.
    throw new GoogleOAuthDisabledError();
  }
  const existing = runningTokenResolutions.get(credentialId);
  if (existing) return existing;
  const promise = resolveAccessToken(credentialId).finally(() => {
    runningTokenResolutions.delete(credentialId);
  });
  runningTokenResolutions.set(credentialId, promise);
  return promise;
}

async function resolveAccessToken(
  credentialId: number,
): Promise<string | null> {
  const row = await findTokenRow(credentialId);
  if (!row) return null;

  // §5.3 step 3: the stored token while expiresAt - 60 s is in the future.
  if (
    row.expiresAt &&
    row.expiresAt.getTime() - TOKEN_REFRESH_MARGIN_MS > Date.now()
  ) {
    return safeDecryptAccessToken(row.accessToken, credentialId);
  }

  if (!row.refreshToken) {
    // An expired token with nothing to refresh it — the reconnect path.
    Logger.warn(
      `[email-oauth] no refresh token for credential ${credentialId} — reconnect the Google account in settings`,
    );
    return null;
  }

  let previousRefreshPlaintext: string;
  try {
    previousRefreshPlaintext = decryptToken(row.refreshToken);
  } catch (error) {
    Logger.error(
      `[email-oauth] stored refresh token for credential ${credentialId} could not be decrypted — reconnect the Google account:`,
      error,
    );
    return null;
  }

  try {
    const response = await refreshGoogleToken(previousRefreshPlaintext);
    // §5.3 step 3: persist the ROTATED pair — Google may issue a new
    // refresh token; when it does not, the previous one carries over.
    await storeOauthTokens(credentialId, {
      accessToken: response.accessToken,
      refreshToken: response.refreshToken ?? previousRefreshPlaintext,
      expiresAt: expiryFrom(response),
    });
    return response.accessToken;
  } catch (error) {
    // A failed refresh (Google down, revoked grant, ...) logs loudly and
    // yields null — the consumers deny with "reconnect", and the next
    // call retries the refresh (the row is still expired).
    Logger.error(
      `[email-oauth] token refresh failed for credential ${credentialId}:`,
      error,
    );
    return null;
  }
}

/** `expires_in` seconds from now → the absolute expiry (null when omitted). */
function expiryFrom(response: GoogleTokenResponse): Date | null {
  return response.expiresIn != null
    ? new Date(Date.now() + response.expiresIn * 1000)
    : null;
}

// ---------------------------------------------------------------------------
// The connect flow (§5.3 step 2 + §3.4 credential upsert)
// ---------------------------------------------------------------------------

/**
 * The expected connect failures — the callback route maps each onto its
 * `?google_oauth=<reason>` settings redirect (S15 renders the toast).
 * Unexpected failures (DB down, ...) throw; the route catches them into
 * the generic `error` reason.
 */
export type GoogleConnectFailureReason =
  | "disabled"
  | "invalid-state"
  | "missing-code"
  | "exchange-failed"
  | "no-email";

export type GoogleConnectResult =
  | { ok: true; credentialId: number; email: string }
  | { ok: false; reason: GoogleConnectFailureReason };

/**
 * Complete one Google connect (§5.3 step 2): verify the CSRF state,
 * exchange the code, upsert the credential (§3.4: `auth_type='oauth2'`,
 * the Gmail IMAP/SMTP hosts, `user=<email from id_token>`) and store the
 * encrypted token pair (§5.4).
 *
 * Credential upsert (recorded): matched on `user = <email>` (lowest id
 * on a duplicate — the S10 registry dedupe convention). An EXISTING row
 * is switched to the §3.4 Google fields but its `password` is left
 * untouched (auth_type='oauth2' makes it unused; the plan does not
 * authorize destroying a stored secret). The user-assignment join is
 * created ONLY when this flow creates the credential row — connecting
 * never silently grants access to a credential row someone else
 * (an admin) created.
 */
export async function completeGoogleConnect(input: {
  code: string | null;
  state: string | null;
  stateCookie: string | null;
  /** The signed-in user the connect runs for (session, route-gated). */
  userId: string;
  /** Must match the redirectUri the consent URL used (§5.3 step 1). */
  redirectUri: string;
}): Promise<GoogleConnectResult> {
  // §5.1 gate: flag off ⇒ the typed denial, before any DB/network work.
  if (!isGoogleOAuthEnabled()) return { ok: false, reason: "disabled" };

  // §5.3 step 2: verify the state (CSRF) — constant-time, both sides
  // required (a callback without the cookie never matches).
  if (!statesMatch(input.state, input.stateCookie)) {
    return { ok: false, reason: "invalid-state" };
  }
  if (!input.code) return { ok: false, reason: "missing-code" };

  let response: GoogleTokenResponse;
  try {
    response = await exchangeAuthorizationCode({
      code: input.code,
      redirectUri: input.redirectUri,
    });
  } catch (error) {
    // The error carries only the status + Google's error code (§5.5: no
    // body, no secret, no token); the full picture stays in the log.
    Logger.error("[email-oauth] Google connect token exchange failed:", error);
    return { ok: false, reason: "exchange-failed" };
  }

  const email = response.email;
  if (!email) {
    // The id_token carried no usable email claim (§5.2: it feeds the
    // credential's `user` display field). Without it the credential row
    // cannot be keyed — typed denial, nothing written.
    return { ok: false, reason: "no-email" };
  }

  const db = getDb();
  const existing = await db
    .select({ id: email_credentials.id })
    .from(email_credentials)
    .where(eq(email_credentials.user, email))
    .orderBy(asc(email_credentials.id))
    .limit(1);

  let credentialId: number;
  if (existing[0]) {
    credentialId = existing[0].id;
    // §3.4: switch the row to the Google wiring (password untouched —
    // recorded above).
    await db
      .update(email_credentials)
      .set({
        authType: "oauth2",
        host: "imap.gmail.com",
        port: 993,
        secure: true,
        smtpHost: "smtp.gmail.com",
        smtpPort: 465,
        smtpSecure: true,
        updatedAt: new Date(),
      })
      .where(eq(email_credentials.id, credentialId));
  } else {
    const [created] = await db
      .insert(email_credentials)
      .values({
        user: email,
        protocol: "imap",
        password: "",
        authType: "oauth2",
        host: "imap.gmail.com",
        port: 993,
        secure: true,
        smtpHost: "smtp.gmail.com",
        smtpPort: 465,
        smtpSecure: true,
        createdById: input.userId,
      })
      .returning({ id: email_credentials.id });
    if (!created) throw new Error("[email-oauth] credential insert failed");
    credentialId = created.id;
    // Assign the connecting user (composite PK; a re-run after a partial
    // failure is a no-op, not a duplicate-key crash).
    await db
      .insert(email_credentials_to_users)
      .values({ emailCredentialsId: credentialId, userId: input.userId })
      .onConflictDoNothing();
  }

  // §5.4: the encrypted token pair (upsert — re-consenting replaces).
  await storeOauthTokens(credentialId, {
    accessToken: response.accessToken,
    refreshToken: response.refreshToken,
    expiresAt: expiryFrom(response),
  });

  return { ok: true, credentialId, email };
}

/**
 * The status surface behind `email.google.status` (plan §5.1 gate 3,
 * §7-S11): the credential resolved under the caller's assignments
 * (the S2 existence-hiding rule), the §3.4 auth type, and the token
 * row's expiry — the ONLY token-table column this reads (the token
 * columns themselves are never selected: structural non-leak, §3.5).
 */
export interface GoogleCredentialStatus {
  credentialId: number;
  /** oauth2 AND a token row exists (a row-less oauth2 credential is
   * not "connected" — there is nothing to authenticate with). */
  connected: boolean;
  tokenExpiresAt: Date | null;
}

/** Resolve the credential (assignment-checked) + its token expiry. */
export async function getGoogleCredentialStatus(
  currentUserId: string,
  credentialId: number,
): Promise<GoogleCredentialStatus> {
  const db = getDb();
  // The send.ts step-1 lookup shape (no protocol filter — S2 decision 4:
  // DB reads are protocol-agnostic).
  const result = await db.query.users.findFirst({
    where: eq(users.id, currentUserId),
    with: { emailCredentials: { with: { emailCredentials: true } } },
  });
  const credential = result?.emailCredentials
    .map((row) => row.emailCredentials)
    .find((row) => row.id === credentialId);
  if (!credential) {
    // The S2 existence-hiding rule — foreign and unknown ids are
    // indistinguishable (the getImapAuth/send.ts message, verbatim).
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "emailCredentials not found",
    });
  }
  const [tokenRow] = await db
    .select({ expiresAt: emailOauthTokens.expiresAt })
    .from(emailOauthTokens)
    .where(eq(emailOauthTokens.emailCredentialsId, credential.id))
    .limit(1);
  return {
    credentialId: credential.id,
    connected: credential.authType === "oauth2" && tokenRow !== undefined,
    tokenExpiresAt: tokenRow?.expiresAt ?? null,
  };
}