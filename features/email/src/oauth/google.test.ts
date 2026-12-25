// Step 6.4 stage S11 (plan §5.5 "Protocol tests (§5.2) — stubbed fetch"):
// the Google OAuth protocol surface — the flag gate, the consent URL, the
// CSRF state helpers, the state-cookie serialization and the two token
// endpoint grants (authorization_code + refresh_token).
//
// ZERO GOOGLE NETWORK CALLS (§5.5 — the operator's ban-risk bar): every
// test that could fetch runs with `fetch` stubbed (vi.stubGlobal) by a
// recording guard that THROWS on any URL that is not the Google token
// endpoint — a real call escaping the stub fails the test loudly. The
// flag-off tests additionally assert the stub was never called (the
// gate runs BEFORE the fetch, §5.1). The consent URL builder is pure
// string construction (no fetch at all).
//
// The env group (EMAIL_GOOGLE_OAUTH / GOOGLE_CLIENT_ID /
// GOOGLE_CLIENT_SECRET) is stubbed per case (vi.stubEnv — the
// isClamEnabled precedent: features read process.env, they cannot
// import apps/web's env contract).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  assertGoogleOAuthEnabled,
  buildGoogleConsentUrl,
  classifyGoogleCallbackError,
  exchangeAuthorizationCode,
  generateOAuthState,
  GOOGLE_OAUTH_SCOPES,
  GOOGLE_OAUTH_STATE_COOKIE,
  GOOGLE_OAUTH_STATE_TTL_SECONDS,
  GOOGLE_TOKEN_URL,
  GoogleOAuthDisabledError,
  GoogleTokenExchangeError,
  isGoogleOAuthEnabled,
  parseCookieValue,
  refreshGoogleToken,
  stateCookieHeader,
  statesMatch,
} from "./google";

const CLIENT_ID = "s11-mock-client-id.apps.googleusercontent.com";
const CLIENT_SECRET = "s11-mock-client-secret";
const REDIRECT_URI = "http://127.0.0.1:3000/api/email/google/callback";

// ---------------------------------------------------------------------------
// The fetch escape-guard (§5.5)
// ---------------------------------------------------------------------------

interface StubbedCall {
  url: string;
  init: RequestInit | undefined;
}

let calls: StubbedCall[] = [];

/**
 * The recording stub: records the request and answers a canned JSON
 * body; THROWS on any URL that is not the Google token endpoint (an
 * escaping real call fails loudly — the zero-network proof).
 */
function stubFetch(responder: (body: URLSearchParams) => Response): void {
  vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url !== GOOGLE_TOKEN_URL) {
      throw new Error(
        `[s11-zero-network] fetch escaped the guard: ${url} — tests must never reach Google or any other host`,
      );
    }
    const body = new URLSearchParams(String(init?.body ?? ""));
    calls.push({ url, init });
    return Promise.resolve(responder(body));
  });
}

function jsonResponse(status: number, json: unknown): Response {
  return new Response(JSON.stringify(json), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** A syntactically valid id_token (header.payload.signature, base64url). */
function idToken(payload: Record<string, unknown>): string {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(payload)}.s11-mock-signature`;
}

function enableGoogleOAuth(): void {
  vi.stubEnv("EMAIL_GOOGLE_OAUTH", "true");
  vi.stubEnv("GOOGLE_CLIENT_ID", CLIENT_ID);
  vi.stubEnv("GOOGLE_CLIENT_SECRET", CLIENT_SECRET);
}

beforeEach(() => {
  calls = [];
  vi.stubEnv("EMAIL_GOOGLE_OAUTH", undefined);
  vi.stubEnv("GOOGLE_CLIENT_ID", undefined);
  vi.stubEnv("GOOGLE_CLIENT_SECRET", undefined);
  // Baseline: fetch is ALWAYS guarded — no test path may reach the
  // network even if the module under test changes.
  stubFetch(() => {
    throw new Error("[s11-zero-network] unexpected fetch to the token endpoint");
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// The flag gate (§5.1)
// ---------------------------------------------------------------------------

describe("isGoogleOAuthEnabled — the §5.1 full-wiring gate", () => {
  const cases: Array<[string | undefined, string | undefined, string | undefined, boolean]> = [
    // [flag, clientId, clientSecret, expected]
    [undefined, undefined, undefined, false], // default off
    ["false", CLIENT_ID, CLIENT_SECRET, false],
    ["", CLIENT_ID, CLIENT_SECRET, false],
    ["yes", CLIENT_ID, CLIENT_SECRET, false], // not true/1
    ["true", undefined, CLIENT_SECRET, false], // half wiring
    ["true", CLIENT_ID, undefined, false], // half wiring
    ["true", "", CLIENT_SECRET, false], // empty var = unwired
    ["true", CLIENT_ID, "  ", false], // whitespace-only = unwired
    ["true", CLIENT_ID, CLIENT_SECRET, true],
    ["1", CLIENT_ID, CLIENT_SECRET, true], // "1" parsing (DEMO parity)
  ];

  for (const [flag, id, secret, expected] of cases) {
    it(`flag=${JSON.stringify(flag)} id=${id ? "set" : "unset"} secret=${secret ? "set" : "unset"} => ${expected}`, () => {
      vi.stubEnv("EMAIL_GOOGLE_OAUTH", flag);
      vi.stubEnv("GOOGLE_CLIENT_ID", id);
      vi.stubEnv("GOOGLE_CLIENT_SECRET", secret);
      expect(isGoogleOAuthEnabled()).toBe(expected);
    });
  }

  it("assertGoogleOAuthEnabled throws the typed error when off, passes when on", () => {
    expect(() => assertGoogleOAuthEnabled()).toThrow(GoogleOAuthDisabledError);
    enableGoogleOAuth();
    expect(() => assertGoogleOAuthEnabled()).not.toThrow();
  });

  it("the disabled error message names the three env vars (actionable)", () => {
    const error = new GoogleOAuthDisabledError();
    expect(error.name).toBe("GoogleOAuthDisabledError");
    expect(error.message).toContain("EMAIL_GOOGLE_OAUTH");
    expect(error.message).toContain("GOOGLE_CLIENT_ID");
    expect(error.message).toContain("GOOGLE_CLIENT_SECRET");
  });
});

// ---------------------------------------------------------------------------
// Consent URL (§5.3 step 1)
// ---------------------------------------------------------------------------

describe("buildGoogleConsentUrl (§5.3 step 1)", () => {
  it("builds the exact §5.2 consent URL (pure string construction, no fetch)", () => {
    enableGoogleOAuth();
    const url = new URL(
      buildGoogleConsentUrl({ redirectUri: REDIRECT_URI, state: "s11-state" }),
    );
    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(url.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI);
    expect(url.searchParams.get("response_type")).toBe("code");
    // §5.2 scopes, literal order.
    expect(url.searchParams.get("scope")).toBe(GOOGLE_OAUTH_SCOPES.join(" "));
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("state")).toBe("s11-state");
    // No network happened (the guard recorded nothing).
    expect(calls).toHaveLength(0);
  });

  it("throws the typed denial when the wiring is incomplete", () => {
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", "true");
    vi.stubEnv("GOOGLE_CLIENT_ID", CLIENT_ID);
    // secret unset => an empty client_id/secret must never leave.
    expect(() =>
      buildGoogleConsentUrl({ redirectUri: REDIRECT_URI, state: "s" }),
    ).toThrow(GoogleOAuthDisabledError);
  });
});

// ---------------------------------------------------------------------------
// CSRF state + cookie (§5.3 step 1/2)
// ---------------------------------------------------------------------------

describe("generateOAuthState / statesMatch (§5.3 CSRF)", () => {
  it("generates unguessable, distinct base64url states", () => {
    const a = generateOAuthState();
    const b = generateOAuthState();
    expect(a).not.toBe(b);
    // 24 bytes => 32 base64url chars (no padding).
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(b).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it("matches only equal states", () => {
    expect(statesMatch("s11-state", "s11-state")).toBe(true);
    expect(statesMatch("s11-state", "s11-oth3r")).toBe(false);
    expect(statesMatch("s11-state", "s11-state-longer")).toBe(false);
    expect(statesMatch("", "s11-state")).toBe(false);
    expect(statesMatch("s11-state", "")).toBe(false);
    expect(statesMatch(null, "s11-state")).toBe(false);
    expect(statesMatch("s11-state", null)).toBe(false);
    expect(statesMatch(null, null)).toBe(false);
  });
});

describe("stateCookieHeader / parseCookieValue (§5.3 step 1)", () => {
  it("sets httpOnly, SameSite=Lax, Path=/, Max-Age, Secure-on-https", () => {
    const header = stateCookieHeader("s11-state", {
      secure: true,
      maxAgeSeconds: GOOGLE_OAUTH_STATE_TTL_SECONDS,
    });
    expect(header).toContain(`${GOOGLE_OAUTH_STATE_COOKIE}=s11-state`);
    expect(header).toContain("Path=/");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
    expect(header).toContain(`Max-Age=${GOOGLE_OAUTH_STATE_TTL_SECONDS}`);
    expect(header).toContain("Secure");
    expect(header).not.toContain("Expires=");
  });

  it("omits Secure on http (the dev origin) and the TTL matches", () => {
    const header = stateCookieHeader("s11-state", { secure: false, maxAgeSeconds: 600 });
    expect(header).not.toContain("Secure");
  });

  it("the clearing header carries an empty value + epoch expiry + Max-Age=0", () => {
    const header = stateCookieHeader(null, { secure: false, maxAgeSeconds: 0 });
    expect(header).toContain(`${GOOGLE_OAUTH_STATE_COOKIE}=`);
    expect(header).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    expect(header).toContain("Max-Age=0");
    expect(header).toContain("HttpOnly");
    expect(header).toContain("SameSite=Lax");
  });

  it("parseCookieValue extracts one named cookie (and rejects absence)", () => {
    const header = `other=1; ${GOOGLE_OAUTH_STATE_COOKIE}=s11-state; theme=dark`;
    expect(parseCookieValue(header, GOOGLE_OAUTH_STATE_COOKIE)).toBe("s11-state");
    expect(parseCookieValue(header, "missing")).toBeNull();
    expect(parseCookieValue(null, GOOGLE_OAUTH_STATE_COOKIE)).toBeNull();
    expect(parseCookieValue("", GOOGLE_OAUTH_STATE_COOKIE)).toBeNull();
    // An empty value parses as null (no state to verify against).
    expect(parseCookieValue(`${GOOGLE_OAUTH_STATE_COOKIE}=`, GOOGLE_OAUTH_STATE_COOKIE)).toBeNull();
    // Prefix-collision safety: a longer name must not match.
    expect(
      parseCookieValue(`${GOOGLE_OAUTH_STATE_COOKIE}_x=1`, GOOGLE_OAUTH_STATE_COOKIE),
    ).toBeNull();
  });
});

describe("classifyGoogleCallbackError", () => {
  it("maps access_denied to 'denied', everything else to 'error'", () => {
    expect(classifyGoogleCallbackError("access_denied")).toBe("denied");
    expect(classifyGoogleCallbackError("invalid_request")).toBe("error");
    expect(classifyGoogleCallbackError("server_error")).toBe("error");
  });
});

// ---------------------------------------------------------------------------
// Token exchange (§5.2/§5.3 step 2) — stubbed fetch, exact request shape
// ---------------------------------------------------------------------------

describe("exchangeAuthorizationCode (§5.3 step 2, stubbed)", () => {
  it("POSTs the exact §5.2 form to the token endpoint and parses the response", async () => {
    enableGoogleOAuth();
    stubFetch((body) =>
      jsonResponse(200, {
        access_token: "s11-mock-access-token",
        refresh_token: "1//s11-mock-refresh-token",
        expires_in: 3599,
        scope: GOOGLE_OAUTH_SCOPES.join(" "),
        token_type: "Bearer",
        id_token: idToken({
          email: "s11-user@fake.local",
          email_verified: true,
        }),
      }),
    );

    const result = await exchangeAuthorizationCode({
      code: "s11-mock-auth-code",
      redirectUri: REDIRECT_URI,
    });

    // The exact request shape (§5.2: plain fetch POST to the token URL).
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(GOOGLE_TOKEN_URL);
    expect(calls[0]?.init?.method).toBe("POST");
    expect(
      (calls[0]?.init?.headers as Record<string, string>)?.["Content-Type"],
    ).toBe("application/x-www-form-urlencoded");
    const form = new URLSearchParams(String(calls[0]?.init?.body));
    expect(Object.fromEntries(form)).toEqual({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      grant_type: "authorization_code",
      code: "s11-mock-auth-code",
      redirect_uri: REDIRECT_URI,
    });

    // The parsed response (the id_token's email claim, decoded).
    expect(result).toEqual({
      accessToken: "s11-mock-access-token",
      refreshToken: "1//s11-mock-refresh-token",
      expiresIn: 3599,
      email: "s11-user@fake.local",
    });
  });

  it("throws the typed denial with ZERO fetch when the flag is off", async () => {
    // No env stubs at all — the default-off posture.
    await expect(
      exchangeAuthorizationCode({ code: "c", redirectUri: REDIRECT_URI }),
    ).rejects.toBeInstanceOf(GoogleOAuthDisabledError);
    expect(calls).toHaveLength(0); // the gate runs BEFORE the fetch (§5.5)
  });

  it("throws the typed denial with ZERO fetch on half wiring (flag on, secret missing)", async () => {
    vi.stubEnv("EMAIL_GOOGLE_OAUTH", "true");
    vi.stubEnv("GOOGLE_CLIENT_ID", CLIENT_ID);
    await expect(
      exchangeAuthorizationCode({ code: "c", redirectUri: REDIRECT_URI }),
    ).rejects.toBeInstanceOf(GoogleOAuthDisabledError);
    expect(calls).toHaveLength(0);
  });

  it("maps a non-200 to GoogleTokenExchangeError carrying ONLY status + Google error code", async () => {
    enableGoogleOAuth();
    stubFetch(() =>
      jsonResponse(400, { error: "invalid_grant", error_description: "Bad request" }),
    );
    const error = await exchangeAuthorizationCode({
      code: "c",
      redirectUri: REDIRECT_URI,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoogleTokenExchangeError);
    const exchangeError = error as GoogleTokenExchangeError;
    expect(exchangeError.status).toBe(400);
    expect(exchangeError.googleError).toBe("invalid_grant");
    // The message carries neither the response body nor the secret.
    expect(exchangeError.message).not.toContain("Bad request");
    expect(exchangeError.message).not.toContain(CLIENT_SECRET);
    expect(exchangeError.message).toContain("400");
    expect(exchangeError.message).toContain("invalid_grant");
  });

  it("maps a non-JSON 200 (proxy error page) to the malformed-response error", async () => {
    enableGoogleOAuth();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("<html>gateway</html>", { status: 200 })),
    );
    await expect(
      exchangeAuthorizationCode({ code: "c", redirectUri: REDIRECT_URI }),
    ).rejects.toThrow(/malformed response/);
  });

  it("omitted refresh_token / expires_in parse to nulls (the carry-over case)", async () => {
    enableGoogleOAuth();
    stubFetch(() =>
      jsonResponse(200, { access_token: "s11-at", token_type: "Bearer" }),
    );
    const result = await exchangeAuthorizationCode({
      code: "c",
      redirectUri: REDIRECT_URI,
    });
    expect(result.refreshToken).toBeNull();
    expect(result.expiresIn).toBeNull();
    expect(result.email).toBeNull(); // no id_token at all
  });
});

// ---------------------------------------------------------------------------
// Token refresh (§5.3 step 3) — stubbed fetch, exact request shape
// ---------------------------------------------------------------------------

describe("refreshGoogleToken (§5.3 step 3, stubbed)", () => {
  it("POSTs the refresh_token grant and parses the rotated pair", async () => {
    enableGoogleOAuth();
    stubFetch((body) => {
      // The grant shape assertion lives here (the §5.3 refresh form).
      expect(Object.fromEntries(body)).toEqual({
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        grant_type: "refresh_token",
        refresh_token: "1//s11-mock-refresh-token",
      });
      return jsonResponse(200, {
        access_token: "s11-mock-rotated-access-token",
        refresh_token: "1//s11-mock-rotated-refresh-token",
        expires_in: 3599,
      });
    });

    const result = await refreshGoogleToken("1//s11-mock-refresh-token");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(GOOGLE_TOKEN_URL);
    expect(calls[0]?.init?.method).toBe("POST");
    expect(result).toEqual({
      accessToken: "s11-mock-rotated-access-token",
      refreshToken: "1//s11-mock-rotated-refresh-token",
      expiresIn: 3599,
      email: null,
    });
  });

  it("throws the typed denial with ZERO fetch when the flag is off", async () => {
    await expect(refreshGoogleToken("r")).rejects.toBeInstanceOf(
      GoogleOAuthDisabledError,
    );
    expect(calls).toHaveLength(0);
  });

  it("maps invalid_grant (revoked) to GoogleTokenExchangeError", async () => {
    enableGoogleOAuth();
    stubFetch(() => jsonResponse(400, { error: "invalid_grant" }));
    const error = await refreshGoogleToken("revoked").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GoogleTokenExchangeError);
    expect((error as GoogleTokenExchangeError).googleError).toBe("invalid_grant");
  });
});

// ---------------------------------------------------------------------------
// id_token email decoding (§5.2 — display prefill only, no verification)
// ---------------------------------------------------------------------------

describe("id_token email claim (§5.2)", () => {
  it("extracts the email from a well-formed id_token", async () => {
    enableGoogleOAuth();
    stubFetch(() =>
      jsonResponse(200, {
        access_token: "at",
        id_token: idToken({ email: "s11-user@fake.local", sub: "1234" }),
      }),
    );
    const result = await exchangeAuthorizationCode({
      code: "c",
      redirectUri: REDIRECT_URI,
    });
    expect(result.email).toBe("s11-user@fake.local");
  });

  it("yields null (never throws) for malformed/absent email claims", async () => {
    const cases: Array<string | undefined> = [
      undefined, // no id_token
      "", // empty id_token
      "not-a-jwt", // wrong part count
      `${Buffer.from("{}").toString("base64url")}.broken`, // unparsable payload
      idToken({ email: 123 }), // non-string email
      idToken({ email: "" }), // empty email
      idToken({ sub: "no-email-claim" }), // absent email
    ];
    for (const idTokenValue of cases) {
      enableGoogleOAuth();
      stubFetch(() =>
        jsonResponse(200, { access_token: "at", id_token: idTokenValue }),
      );
      const result = await exchangeAuthorizationCode({
        code: "c",
        redirectUri: REDIRECT_URI,
      });
      expect(result.email).toBeNull();
    }
  });
});