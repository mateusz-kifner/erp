import { createFileRoute } from "@tanstack/react-router"
// Pulls in the `server` route-option type augmentation (declared in
// @tanstack/start-client-core, re-exported by @tanstack/react-start).
// Type-only: no runtime import.
import type {} from "@tanstack/react-start"

import { handleTrpcRequest } from "@/server/rpc"

/**
 * The tRPC HTTP endpoint of the app (bare form).
 *
 * TanStack Start server route (the `server.handlers` property on
 * `createFileRoute`) running tRPC v11's fetch adapter. Procedure paths
 * are path segments after the endpoint, so the splat sibling
 * `./trpc/$` carries the actual calls; this route covers the bare
 * endpoint for clients that hit it directly.
 *
 * Context is empty until the Better Auth stage wires the session in.
 */
export const Route = createFileRoute("/api/trpc")({
  server: {
    handlers: {
      GET: ({ request }) => handleTrpcRequest(request),
      POST: ({ request }) => handleTrpcRequest(request),
    },
  },
})
