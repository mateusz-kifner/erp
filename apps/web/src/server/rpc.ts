import { fetchRequestHandler } from "@trpc/server/adapters/fetch"

import { appRouter } from "@/server/router"

/**
 * The single tRPC HTTP entrypoint, shared by the `/api/trpc` and
 * `/api/trpc/$` server routes. All procedure paths are path segments
 * after the endpoint, so tRPC parses them from the request URL.
 *
 * Kept out of `./trpc.ts` (which the root router imports) to avoid an
 * import cycle between the trpc init and the router aggregation.
 * Context is empty until the Better Auth stage wires the session in.
 */
export function handleTrpcRequest(req: Request) {
  return fetchRequestHandler({
    endpoint: "/api/trpc",
    req,
    router: appRouter,
    createContext: () => ({}),
  })
}
