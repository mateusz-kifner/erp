import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

import { handleTrpcRequest } from "@/server/rpc"

/**
 * The tRPC HTTP endpoint of the app (splat form).
 *
 * tRPC puts procedure paths in the URL after the endpoint
 * (`/api/trpc/ping?batch=1`), so this splat route is the one that
 * actually serves procedure calls; `../trpc` covers the bare endpoint.
 * Both share `handleTrpcRequest` from `@/server/rpc`.
 */
export const Route = createFileRoute("/api/trpc/$")({
  server: {
    handlers: {
      GET: ({ request }) => handleTrpcRequest(request),
      POST: ({ request }) => handleTrpcRequest(request),
    },
  },
})
