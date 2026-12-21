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
  ORGANIZATION_NAME: z.string().default("BlueVoid ERP"),
})

export const env = {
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
    ORGANIZATION_NAME: process.env.ORGANIZATION_NAME,
  }),
  // Legacy NEXT_PUBLIC_DEMO parsing: "true" or "1" enable demo mode.
  DEMO: process.env.DEMO === "true" || process.env.DEMO === "1",
}
