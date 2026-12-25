import { z } from "zod"

/**
 * Server-side env contract for the new app, ported from the legacy
 * `src/env.ts` (t3-env) with the renames the Better Auth stage
 * recorded:
 *
 * - `NEXTAUTH_SECRET` -> `BETTER_AUTH_SECRET` (better-auth also reads
 *   this name natively; in development it falls back to an insecure
 *   default with a warning, in production it refuses to start without
 *   it — same contract as legacy's required NEXTAUTH_SECRET).
 * - `NEXTAUTH_URL` -> `BETTER_AUTH_URL` (the public base URL; better-auth
 *   reads this name natively too. Legacy required it; here it is
 *   optional because better-auth can infer the origin from the request,
 *   but set it in production — OAuth redirects depend on it).
 * - `NEXT_PUBLIC_ORGANIZATION_NAME` -> `ORGANIZATION_NAME` (the new app
 *   is not Next.js; the value is only consumed server-side today, in
 *   the magic-link emails. Default unchanged: "BlueVoid ERP").
 * - `NEXT_PUBLIC_DEMO` -> `DEMO` (same "true"/"1" parsing as legacy).
 * - `DISCORD_CLIENT_ID` / `DISCORD_CLIENT_SECRET` and the
 *   `EMAIL_SERVER_*` / `EMAIL_FROM` magic-link SMTP variables keep their
 *   legacy names; both groups stay optional — a provider is only wired
 *   when its vars are present, exactly like the legacy app.
 * - Step 6.4 S11 (step6-email-modernization-plan.md §5.1) adds the
 *   Google OAuth group: `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
 *   (optional, like the Discord group) and `EMAIL_GOOGLE_OAUTH`
 *   ("true"/"1" parsing, default off — same as `DEMO`). The group is
 *   optional: the email OAuth surface is wired only when the flag AND
 *   both client vars are present (`getClientConfig().googleOAuthEnabled`);
 *   the feature-side gate mirrors the same semantics (features cannot
 *   import this module).
 * - Legacy's `REGISTER_CODE`, `SECRET_COOKIE_PASSWORD`,
 *   `ENABLE_CLAMAV` and the NextAuth/iron-session internals were not
 *   carried over (REGISTER_CODE was dead code in the legacy app; the
 *   rest belong to legacy-only machinery or later stages).
 * - `DATABASE_URL` is not repeated here: @bluevoid/db owns it and
 *   throws its own clear error when it is missing.
 *
 * Parsing happens at import time and never throws for MISSING values
 * (everything is optional or defaulted) so builds, typecheck and env-less
 * dev boots stay green; an INVALID `BETTER_AUTH_URL` fails fast, like
 * legacy's `z.string().url()`.
 */

const serverEnvSchema = z.object({
  BETTER_AUTH_SECRET: z.string().optional(),
  BETTER_AUTH_URL: z.url().optional(),
  DISCORD_CLIENT_ID: z.string().optional(),
  DISCORD_CLIENT_SECRET: z.string().optional(),
  EMAIL_SERVER_HOST: z.string().optional(),
  EMAIL_SERVER_PORT: z.string().optional(),
  EMAIL_SERVER_USER: z.string().optional(),
  EMAIL_SERVER_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  // Step 6.4 S11 (plan §5.1): the Google OAuth client group — optional,
  // wired only when complete (like DISCORD/EMAIL_SERVER_*).
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  ORGANIZATION_NAME: z.string().default("BlueVoid ERP"),
  // TODO error fixing 3: when DEMO is on and this names an email, the demo
  // sign-in page offers an "Admin" login and the app provisions an admin
  // account with that email (idempotently — see ensureDemoAdminUser in
  // @bluevoid/db/seed). Unset = no admin demo login and no admin account is
  // created. Optional, like the Discord/SMTP groups; a plain string (the
  // demo page and the ensure both trim it).
  DEMO_ADMIN: z.string().optional(),
})

export const env = {
  // Optional extra trusted origins for Better Auth (comma-separated; entries
  // may use better-auth's wildcard patterns, e.g. "http://192.168.*.*:*").
  // Additive to the BETTER_AUTH_URL origin, which better-auth always trusts.
  // Needed when the app is served from hosts other than BETTER_AUTH_URL
  // (LAN IPs, preview hostnames) — otherwise better-auth's origin check
  // rejects those requests with "Invalid origin" (403 on every POST auth
  // endpoint).
  BETTER_AUTH_TRUSTED_ORIGINS: (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean),
  ...serverEnvSchema.parse({
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    DISCORD_CLIENT_ID: process.env.DISCORD_CLIENT_ID,
    DISCORD_CLIENT_SECRET: process.env.DISCORD_CLIENT_SECRET,
    EMAIL_SERVER_HOST: process.env.EMAIL_SERVER_HOST,
    EMAIL_SERVER_PORT: process.env.EMAIL_SERVER_PORT,
    EMAIL_SERVER_USER: process.env.EMAIL_SERVER_USER,
    EMAIL_SERVER_PASSWORD: process.env.EMAIL_SERVER_PASSWORD,
    EMAIL_FROM: process.env.EMAIL_FROM,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
    ORGANIZATION_NAME: process.env.ORGANIZATION_NAME,
    DEMO_ADMIN: process.env.DEMO_ADMIN,
  }),
  // Legacy NEXT_PUBLIC_DEMO parsing: "true" or "1" enable demo mode.
  DEMO: process.env.DEMO === "true" || process.env.DEMO === "1",
  // Step 6.4 S11 (plan §5.1): "true"/"1" parsing, same as DEMO — default
  // off. The FULL wiring check (flag AND both client vars) lives in
  // getClientConfig().googleOAuthEnabled; the feature package mirrors
  // the semantics (features cannot import this module).
  GOOGLE_OAUTH:
    process.env.EMAIL_GOOGLE_OAUTH === "true" ||
    process.env.EMAIL_GOOGLE_OAUTH === "1",
}
