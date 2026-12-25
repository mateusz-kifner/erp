// Step 6.4 stage S11 (docs/step6-email-modernization-plan.md §5.2/§5.3):
// the Google OAuth protocol surface — consent URL, token exchange, token
// refresh, the id_token email prefill, the CSRF state + cookie helpers
// and the feature-side flag gate.
//
// Transport choice (plan §5.2): XOAUTH2 over the existing imapflow
// pipeline — NOT the Gmail API. No `googleapis`/`google-auth-library`
// dependency: the token exchange is a plain `fetch` to
// https://oauth2.googleapis.com/token (authorization_code +
// refresh_token grants), exactly as §5.2 specifies.
//
// NEVER LIVE-TESTED (plan §5.5 — the operator's ban-risk bar): every
// test in this stage stubs `fetch` (vi.stubGlobal) and asserts the exact
// request URL/form body/headers against canned responses; the stub
// throws on any URL that is not the Google token endpoint, so a real
// network call escaping the stub fails the test loudly.
//
// Env reading: EMAIL_GOOGLE_OAUTH / GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
// live in apps/web's env contract (§5.1), which this package cannot
// import (dependency direction); they are read straight from
// `process.env` with the same semantics — the `isClamEnabled()` precedent
// (../imap/config.ts). The gate is the FULL wiring (flag AND both client
// vars), mirroring §5.1's `config.googleOAuthEnabled` ("true only when
// flag and both client vars are present"): a half-configured server
// denies loudly instead of sending an empty client_id to Google.
import { randomBytes, timingSafeEqual } from "node:crypto";

import Logger from "js-logger";

/** The Google token endpoint (§5.2 — the only host this module fetches). */
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

/** The Google consent/authorization endpoint (§5.3 step 1). */
const GOOGLE_CONSENT_URL = "https://accounts.google.com/o/oauth2/v2/auth";

/**
 * The requested scopes (§5.2, literal): gmail.modify (IMAP read/write
 * incl. trash), gmail.send (SMTP), openid email profile (the address for
 * the credential's `user` field).
 */
export const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
  "openid email profile",
];

/**
 * The CSRF state cookie (§5.3 step 1: "a random `state` in a short-lived
 * httpOnly cookie"). SameSite=Lax — recorded: Lax (NOT Strict) so the
 * cookie survives Google's cross-site top-level redirect back to the
 * callback; Strict would drop it and fail every connect.
 */
export const GOOGLE_OAUTH_STATE_COOKIE = "bluevoid_email_oauth_state";

/** The state cookie lifetime (§5.3: "short-lived") — 10 minutes. */
export const GOOGLE_OAUTH_STATE_TTL_SECONDS = 600;

/**
 * The settings page the callback redirects back to (§5.3 step 2: "302s to
 * settings with a success toast"). The toast rendering is S15's (plan
 * §7 row S15); this stage owns the redirect + its `google_oauth` query
 * param (values: connected | disabled | invalid-state | missing-code |
 * exchange-failed | no-email | denied | error).
 */
export const GOOGLE_OAUTH_SETTINGS_PATH = "/erp/settings/email-credentials";

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * The typed flag-off denial (§5.1 gate: "with the flag off ... the oauth
 * procedures refuse"). Loud, never silent: thrown BEFORE any network call
 * so a misconfigured server can never reach Google (§5.5 zero-network).
 */
export class GoogleOAuthDisabledError extends Error {
  constructor() {
    super(
      "Google OAuth is not enabled on this server — set EMAIL_GOOGLE_OAUTH=true plus GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET",
    );
    this.name = "GoogleOAuthDisabledError";
  }
}

/**
 * The token-endpoint failure. Carries ONLY the HTTP status and Google's
 * error code (e.g. `invalid_grant`) — never the response body, never the
 * request (which carries the client secret), never a token. Details for
 * debugging go to the server log, not to the error message.
 */
export class GoogleTokenExchangeError extends Error {
  readonly status: number | null;
  readonly googleError: string | null;

  constructor(
    message: string,
    options: { status?: number | null; googleError?: string | null } = {},
  ) {
    super(message);
    this.name = "GoogleTokenExchangeError";
    this.status = options.status ?? null;
    this.googleError = options.googleError ?? null;
  }
}

// ---------------------------------------------------------------------------
// The flag gate (§5.1)
// ---------------------------------------------------------------------------

/**
 * True only when the FULL wiring is present: EMAIL_GOOGLE_OAUTH is
 * "true"/"1" (the DEMO parsing, §5.1) AND both client vars are set —
 * the same semantics as §5.1's `config.googleOAuthEnabled`.
 */
export function isGoogleOAuthEnabled(): boolean {
  const flag =
    process.env.EMAIL_GOOGLE_OAUTH === "true" ||
    process.env.EMAIL_GOOGLE_OAUTH === "1";
  if (!flag) return false;
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

/** Throws {@link GoogleOAuthDisabledError} when the flag gate is off. */
export function assertGoogleOAuthEnabled(): void {
  if (!isGoogleOAuthEnabled()) throw new GoogleOAuthDisabledError();
}

function googleClientCredentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) {
    // assertGoogleOAuthEnabled() gates every caller; this is the
    // belt-and-braces half (an empty client_id must never leave).
    throw new GoogleOAuthDisabledError();
  }
  return { clientId, clientSecret };
}

// ---------------------------------------------------------------------------
// Consent URL + CSRF state (§5.3 step 1)
// ---------------------------------------------------------------------------

/**
 * The consent URL the start route 302s to (§5.3 step 1): client_id,
 * redirect_uri, response_type=code, the §5.2 scopes, access_type=offline
 * (the refresh token) and prompt=consent (force the refresh-token
 * issuance even on re-consent), plus the CSRF state.
 */
export function buildGoogleConsentUrl(input: {
  redirectUri: string;
  state: string;
}): string {
  const { clientId } = googleClientCredentials();
  const url = new URL(GOOGLE_CONSENT_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_OAUTH_SCOPES.join(" "));
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", input.state);
  return url.toString();
}

/** A fresh random CSRF state (base64url, 24 bytes — unguessable). */
export function generateOAuthState(): string {
  return randomBytes(24).toString("base64url");
}

/**
 * The state comparison (CSRF): constant-time, and false when either side
 * is missing/empty (a callback without the cookie never matches).
 */
export function statesMatch(state: string | null, cookie: string | null): boolean {
  if (!state || !cookie) return false;
  const a = Buffer.from(state);
  const b = Buffer.from(cookie);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Classify Google's pre-code `error` param for the settings redirect. */
export function classifyGoogleCallbackError(googleError: string): string {
  return googleError === "access_denied" ? "denied" : "error";
}

// ---------------------------------------------------------------------------
// The state cookie serialization (route-shell helpers, §5.3 step 1/2)
// ---------------------------------------------------------------------------

/**
 * The Set-Cookie header for the state cookie. `state: null` produces the
 * CLEARING header (empty value + epoch expiry — Max-Age=0 alone is not
 * honored by every browser). HttpOnly always; SameSite=Lax (recorded
 * above); Secure only over https (the dev origin is http).
 */
export function stateCookieHeader(
  state: string | null,
  options: { secure: boolean; maxAgeSeconds: number },
): string {
  const parts = [
    `${GOOGLE_OAUTH_STATE_COOKIE}=${state ?? ""}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${options.maxAgeSeconds}`,
  ];
  if (state === null) parts.push("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

/** Parse one named cookie out of a Cookie request header. */
export function parseCookieValue(
  cookieHeader: string | null,
  name: string,
): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    return value.length > 0 ? value : null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Token exchange + refresh (§5.2/§5.3)
// ---------------------------------------------------------------------------

/** The parsed token-endpoint response (plaintext — never persisted as-is). */
export interface GoogleTokenResponse {
  accessToken: string;
  /** Null when Google omitted it (re-consent/rotation edge — the store
   * keeps the previous refresh token in that case). */
  refreshToken: string | null;
  /** `expires_in` in seconds; null when the response omits it. */
  expiresIn: number | null;
  /**
   * The email claim decoded from the id_token WITHOUT signature
   * verification (§5.2 recorded: "decoded ... only to prefill a display
   * field; auth correctness comes from the token itself" — the exchange
   * ran over TLS with the client secret; the email only feeds the
   * credential's `user` display field).
   */
  email: string | null;
}

function decodeIdTokenEmail(idToken: string | null): string | null {
  if (!idToken) return null;
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1] as string, "base64url").toString("utf8"),
    ) as { email?: unknown };
    return typeof payload.email === "string" && payload.email.length > 0
      ? payload.email
      : null;
  } catch {
    // A malformed id_token never fails the connect on its own — the
    // access token is what authenticates; the caller maps the missing
    // email to its own typed denial (§5.3 step 2 needs it for `user`).
    return null;
  }
}

function parseGoogleTokenResponse(json: unknown): GoogleTokenResponse {
  const obj = (json ?? null) as Record<string, unknown> | null;
  const accessToken = obj?.access_token;
  if (typeof accessToken !== "string" || accessToken.length === 0) {
    throw new GoogleTokenExchangeError(
      "Google token endpoint returned a malformed response (no access_token)",
    );
  }
  const refreshTokenRaw = obj?.refresh_token;
  const expiresInRaw = obj?.expires_in;
  return {
    accessToken,
    refreshToken:
      typeof refreshTokenRaw === "string" && refreshTokenRaw.length > 0
        ? refreshTokenRaw
        : null,
    expiresIn:
      typeof expiresInRaw === "number" &&
      Number.isFinite(expiresInRaw) &&
      expiresInRaw > 0
        ? Math.floor(expiresInRaw)
        : null,
    email: decodeIdTokenEmail(
      typeof obj?.id_token === "string" ? obj.id_token : null,
    ),
  };
}

/**
 * The single token-endpoint POST (§5.2: "token exchange is `fetch` to
 * https://oauth2.googleapis.com/token"). The flag gate runs BEFORE the
 * fetch (§5.5 zero-network guarantee); the response body is never
 * logged in full (it can carry tokens) — only the status + Google's
 * error code reach the log and the error.
 */
async function postToTokenEndpoint(
  body: URLSearchParams,
  grant: string,
): Promise<GoogleTokenResponse> {
  assertGoogleOAuthEnabled();
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Non-JSON body (a proxy error page, etc.) — handled below.
  }
  if (!response.ok) {
    const googleError =
      typeof (json as { error?: unknown } | null)?.error === "string"
        ? ((json as { error: string }).error)
        : null;
    Logger.error(
      `[email-oauth] token endpoint responded ${response.status} for the ${grant} grant${googleError ? ` (${googleError})` : ""}`,
    );
    throw new GoogleTokenExchangeError(
      `Google token endpoint responded ${response.status}${googleError ? ` (${googleError})` : ""} for the ${grant} grant`,
      { status: response.status, googleError },
    );
  }
  return parseGoogleTokenResponse(json);
}

/**
 * The authorization_code grant (§5.3 step 2). Throws
 * {@link GoogleOAuthDisabledError} when the flag is off (BEFORE any
 * network) and {@link GoogleTokenExchangeError} on any endpoint failure.
 */
export async function exchangeAuthorizationCode(input: {
  code: string;
  redirectUri: string;
}): Promise<GoogleTokenResponse> {
  const { clientId, clientSecret } = googleClientCredentials();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: input.redirectUri,
  });
  return postToTokenEndpoint(body, "authorization_code");
}

/**
 * The refresh_token grant (§5.3 step 3). Same gate + failure contract as
 * the code exchange. Google MAY rotate the refresh token (the response
 * carries a new one); the store persists whichever arrives.
 */
export async function refreshGoogleToken(
  refreshToken: string,
): Promise<GoogleTokenResponse> {
  const { clientId, clientSecret } = googleClientCredentials();
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  return postToTokenEndpoint(body, "refresh_token");
}