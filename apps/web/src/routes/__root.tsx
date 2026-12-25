import { HeadContent, Scripts, createRootRoute } from "@tanstack/react-router"
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools"
import { TanStackDevtools } from "@tanstack/react-devtools"
import { TranslationsProvider, useLocale } from "@bluevoid/i18n"

import ErrorPage from "@/components/ErrorPage"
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
      // Brand favicon stolen from blog-tanstack/public/favicon.ico (the blue
      // plumeria). The head previously declared no icon link at all, so the
      // tab fell back to the stock TanStack atom /favicon.ico in public/.
      {
        rel: "icon",
        href: "/favicon.ico",
        type: "image/x-icon",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      // PWA installability (TODO Step 5): the manifest is the whole contract —
      // Chrome/Edge install promotion no longer requires a service worker
      // (dropped in 108/112), and iOS "Add to Home Screen" reads the manifest
      // + apple-touch-icon. No service worker is registered on purpose: the
      // app is DB-backed with live SSE events, so an offline cache needs
      // product decisions the operator has not made (see
      // docs/step5-pwa-adjudication.md).
      {
        rel: "manifest",
        href: "/manifest.json",
      },
      {
        rel: "apple-touch-icon",
        href: "/bluevoid-192x192.png",
      },
    ],
  }),
  // Stage F: the app-level error surfaces — the ported counterparts of
  // the legacy `pages/404.tsx`, `pages/500.tsx` and `pages/_error.tsx`.
  // Both render the ported ErrorPage component (components/ErrorPage.tsx):
  // - notFoundComponent  <- legacy 404.tsx (`<ErrorPage statusCode={404} />`)
  // - errorComponent     <- legacy _error.tsx via 500.tsx / the Next
  //   `getInitialProps` statusCode extraction. A thrown error WITHOUT a
  //   statusCode is a server error, so the default here is 500 (the
  //   legacy client-crash branch — falsy statusCode — still renders
  //   inside the component, but the router always hands an Error here).
  // Router 1.171 has NO `defaultErrorComponent`: the root route's
  // errorComponent IS the fallback for every route.
  notFoundComponent: () => <ErrorPage statusCode={404} />,
  errorComponent: ({ error }) => (
    <ErrorPage
      statusCode={(error as { statusCode?: number }).statusCode ?? 500}
    />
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
