import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { createTRPCReact } from "@trpc/react-query"
import { httpBatchLink, httpSubscriptionLink, splitLink } from "@trpc/client"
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
        // Step 4 stage B (docs/step4-ws-design.md §6.2): subscriptions
        // ride tRPC's native SSE over the SAME /api/trpc endpoint
        // (`httpSubscriptionLink`, browser EventSource — same-origin
        // cookies are the credential, no connectionParams, no new
        // handshake); queries/mutations stay on httpBatchLink, so all
        // 16+ features keep their unchanged behavior and reads keep
        // working if a stream ever drops. splitLink routes by op.type
        // (v11.37 has splitLink; the legacy v10-rc app had no split and
        // sent everything over wsLink — the anti-pattern this avoids).
        //
        // SSR-safe: the links construct lazily and
        // `httpSubscriptionLink` only touches `globalThis.EventSource`
        // when a subscription operation executes — subscriptions never
        // run server-side (design §6.2).
        splitLink({
          condition: (op) => op.type === "subscription",
          true: httpSubscriptionLink({
            url: "/api/trpc",
            // v11.37: the transformer is a link option, not a client
            // option (same recorded decision as the batch link below).
            transformer: superjson,
          }),
          false: httpBatchLink({
            url: "/api/trpc",
            // v11.37: the transformer is a link option, not a client option.
            transformer: superjson,
          }),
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
