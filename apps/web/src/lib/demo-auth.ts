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
 */
export const DEMO_MAGIC_LINK_VERIFY_URL =
  `/api/auth/magic-link/verify?token=${DEMO_MAGIC_LINK_TOKEN}&callbackURL=/`
