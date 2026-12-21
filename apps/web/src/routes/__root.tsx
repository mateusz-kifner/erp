import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router"
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools"
import { TanStackDevtools } from "@tanstack/react-devtools"
import { TranslationsProvider, useLocale } from "@bluevoid/i18n"

import { TrpcProvider } from "@/lib/trpc"

import appCss from "../styles.css?url"

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: "TanStack Start Starter",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),
  notFoundComponent: () => (
    <main className="container mx-auto p-4 pt-16">
      <h1>404</h1>
      <p>The requested page could not be found.</p>
    </main>
  ),
  shellComponent: AppShell,
})

// The i18n provider wraps the whole shell so every route (and the <html lang>
// attribute below) sees the active locale — the TanStack Start counterpart of
// the legacy app-wide `router.locale` / `useTranslation` setup.
function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <TranslationsProvider>
      <RootDocument>{children}</RootDocument>
    </TranslationsProvider>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  const { locale } = useLocale()
  return (
    <html lang={locale}>
      <head>
        <HeadContent />
      </head>
      <body>
        <TrpcProvider>{children}</TrpcProvider>
        <TanStackDevtools
          config={{
            position: "bottom-right",
          }}
          plugins={[
            {
              name: "Tanstack Router",
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
        <Scripts />
      </body>
    </html>
  )
}
