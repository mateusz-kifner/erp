import { createAuthClient } from "better-auth/react"
import { magicLinkClient } from "better-auth/client/plugins"

/**
 * Type-only injection of the `role` user additional field (defined in
 * src/server/auth.ts as a Better Auth `user.additionalFields` entry).
 *
 * Better Auth's client does NOT infer the server's `additionalFields`
 * on its own — the stock client session user type is just
 * `{ id, email, name, image, emailVerified, ... }`. The server DOES put
 * `role` on the session (a fresh DB read on every getSession), and the
 * app gates UI on it (the settings page's "manage users" /
 * global-properties buttons, the user-management pages). This plugin
 * carries the field's shape through `$InferServerPlugin.schema` — the
 * documented better-auth mechanism ("only used for type inference;
 * don't pass the actual plugin") — so
 * `authClient.useSession().data.user.role` is typed.
 *
 * The field config mirrors src/server/auth.ts: `type: "string"`,
 * `required: false` (the column is nullable and the session middleware
 * denies falsy roles), `defaultValue: "normal"`, `input: false` (never
 * settable through a sign-in request). The output type better-auth
 * infers from a `required: false` + string-`defaultValue` field is
 * `string | null | undefined` — matching the tRPC context's
 * `TrpcContextSessionUser.role` (packages/trpc/src/context.ts).
 *
 * No runtime behavior: the plugin declares no endpoints/actions/atoms,
 * so better-auth registers nothing for it. Recorded decision, stage F.
 */
const roleFieldInferencePlugin = {
  id: "role-field-inference",
  $InferServerPlugin: {
    schema: {
      user: {
        fields: {
          role: {
            type: "string",
            required: false,
            defaultValue: "normal",
            input: false,
          },
        },
      },
    },
  },
} as const

/**
 * Better Auth client for the browser, for the auth pages and the
 * app shell that land in later step 2 stages.
 *
 * Stage F: the import switched from `better-auth/client` to
 * `better-auth/react` — the react entry's `createAuthClient` is a
 * superset (same client API plus the `useSession()` store hook the
 * ported pages and the settings page consume).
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
  plugins: [magicLinkClient(), roleFieldInferencePlugin],
})
