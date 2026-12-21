import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createTRPCReact } from "@trpc/react-query"
import { httpBatchLink } from "@trpc/client"
import { useState } from "react"
import superjson from "superjson"

import type { AppRouter } from "@/server/router"

/**
 * Client-side tRPC wiring: typed React hooks + query client provider.
 *
 * `AppRouter` is imported type-only, so no server code leaks into the
 * browser bundle. Later stages call procedures via `trpc.<feature>.*`.
 */
export const trpc = createTRPCReact<AppRouter>()

/**
 * The root router's namespace union (`address`, `order`, ...).
 *
 * Stands in for the `RouterNames` type the legacy page components import
 * from `@/utils/trpc` — note the legacy file never actually exported it,
 * so those imports were dead type references there; here they resolve to
 * the mounted router names, which is what `entryName` indexes.
 */
export type RouterNames = keyof AppRouter["_def"]["procedures"]

export function TrpcProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 10_000,
            retry: false,
          },
        },
      })
  )
  const [trpcClient] = useState(() =>
    trpc.createClient({
      links: [
        httpBatchLink({
          url: "/api/trpc",
          // v11.37: the transformer is a link option, not a client option.
          transformer: superjson,
        }),
      ],
    })
  )

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </trpc.Provider>
  )
}
