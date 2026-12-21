import { createAuthClient } from "better-auth/client"
import { magicLinkClient } from "better-auth/client/plugins"

/**
 * Better Auth client for the browser, for the auth pages and the
 * app shell that land in later step 2 stages.
 *
 * Same-origin by default: the client talks to the `/api/auth` handler
 * mounted on this app (src/routes/api/auth/$.ts), so no baseURL is
 * needed. `magicLinkClient` exposes `authClient.signIn.magicLink(...)`
 * (the legacy EmailProvider sign-in) and `authClient.magicLink.verify`.
 * Discord sign-in needs no plugin: `authClient.signIn.social({
 * provider: "discord" })` is built in.
 *
 * Role gating on screens: `authClient.useSession()` (better-auth/react)
 * exposes `session.user.role` — the additional field wired in
 * src/server/auth.ts; the authoritative checks stay server-side (the
 * tRPC role procedures in src/server/trpc.ts).
 */
export const authClient = createAuthClient({
  plugins: [magicLinkClient()],
})
