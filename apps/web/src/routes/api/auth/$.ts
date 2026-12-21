import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

import { getAuth } from "@/server/auth"

/**
 * The Better Auth HTTP endpoint, mounted as a TanStack Start server
 * route (the official integration pattern — better-auth.com/docs/
 * integrations/tanstack). Every Better Auth route lives under the
 * `/api/auth` base path (`/api/auth/get-session`, `/api/auth/sign-in/
 * social`, `/api/auth/callback/discord`, `/api/auth/magic-link/verify`,
 * ...), so the splat route forwards the whole request to
 * `auth.handler`, which routes internally.
 *
 * The handler is reached lazily (`getAuth()`), matching the repo's
 * lazy-`getDb()` convention: the app builds and boots without auth env;
 * calling an auth endpoint while unconfigured fails loudly at that
 * point instead of at import time.
 */
export const Route = createFileRoute("/api/auth/$")({
  server: {
    handlers: {
      GET: ({ request }) => getAuth().handler(request),
      POST: ({ request }) => getAuth().handler(request),
    },
  },
})
