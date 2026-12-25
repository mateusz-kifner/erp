// Stage 6.2 demo mode — shared demo sign-in constants.
//
// The magicLink plugin issues the FIXED token "testuser" when DEMO is on
// (src/server/auth.ts, legacy parity: `generateToken: env.DEMO ? () =>
// "testuser" : undefined`), and the one-click demo sign-in verifies that
// token directly — no email in the loop (demo mode runs without SMTP).
//
// The token is public by design in demo mode (the legacy codebase carried
// the same fixed string); DEMO=false never issues it (random tokens only),
// so nothing here is a production credential. Recorded, stage 6.2.

/** The fixed magic-link token demo mode issues (server: src/server/auth.ts). */
export const DEMO_MAGIC_LINK_TOKEN = "testuser"

/**
 * The verify URL the demo sign-in navigates to after requesting the magic
 * link for the chosen demo login (TODO error fixing 3: one button per
 * role — the requested email rides in the verification VALUE, so this
 * email-agnostic URL signs in whichever account was just requested).
 * Full-page navigation (NOT a router navigate, NOT a useEffect): the
 * verify endpoint consumes the token, creates the session (the role gate
 * runs), sets the cookie and 302s to "/". `callbackURL=/` is REQUIRED —
 * without it Better Auth's verify answers 200 JSON instead of redirecting
 * (the cookie still lands, but the user stares at raw JSON). Recorded on
 * SigninPage: an effect-driven hop double-fired the single-use verify and
 * its INVALID_TOKEN error redirect won over the successful one.
 *
 * `errorCallbackURL=/auth/signin` (TODO PC3): better-auth appends
 * `?error=<code>` to errorCallbackURL — which defaults to callbackURL —
 * when a verify fails (invalid/expired/consumed token). With only
 * callbackURL=/ a failed verify landed on the root landing page, which
 * renders no ?error= state: a silent dead end (measured: a direct visit
 * to /auth/verify-request in demo mode ended at /?error=INVALID_TOKEN).
 * The sign-in page's ?error= banner is the app's designated failure
 * surface (SignInErrorTypes), so errors route back there; unknown codes
 * fall back to its default message.
 */
export const DEMO_MAGIC_LINK_VERIFY_URL =
  `/api/auth/magic-link/verify?token=${DEMO_MAGIC_LINK_TOKEN}&callbackURL=/&errorCallbackURL=/auth/signin`
