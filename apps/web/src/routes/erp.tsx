import { useEffect } from "react"
import { createFileRoute, Outlet, useSearch } from "@tanstack/react-router"
import { useLocale } from "@bluevoid/i18n"
import dayjs from "dayjs"
import { ErrorBoundary } from "react-error-boundary"
import { Toaster } from "sonner"

import LayoutERP from "@/components/layout/LayoutERP"
import { TooltipProvider } from "@/components/ui/Tooltip"
import { WelcomeGuideProvider } from "@/components/welcome/WelcomeGuideProvider"
import { UserContextProvider } from "@/context/userContext"
import { ShortcutsProvider } from "@/lib/shortcuts/ShortcutsProvider"

// Side-effect import: the dayjs plugin setup the legacy `src/pages/_app.tsx`
// did once for the whole app (every dayjs consumer is an /erp page).
import "@/lib/dayjs"

/**
 * The `/erp` shell — the ported counterpart of the legacy `pages/_app.tsx`
 * provider stack (SessionProvider/ExperimentalContextProvider dropped:
 * next-auth and the experimental context are not ported) plus its
 * LayoutERP/LayoutAuth switch:
 *
 * - legacy `_app` rendered `LayoutERP` for `/erp*` paths and `LayoutAuth`
 *   (bare `<main>`) everywhere else AND whenever `?no-ui=1` — the flag the
 *   Workspace tab middle-click popup uses for its focused window. The bare
 *   main is inlined below (a port of the legacy LayoutAuth component).
 * - The legacy `<Head><title>BlueVoid ERP</title>` became this route's head.
 * - The legacy top-level `<ErrorBoundary fallback="Application crashed">`
 *   wraps the outlet.
 * - 6.9 (operator-requested 2026-12-25): the app-wide keyboard shortcut
 *   layer (`@/lib/shortcuts`) mounts around the LayoutERP branch — the
 *   full-chrome ERP shell. The no-ui popups get no bindings (recorded).
 * - 6.6 (TODO 6.6): the guided welcome (`@/components/welcome`) mounts on
 *   the same full-chrome branch — the first-run trigger + the Header /
 *   Settings re-open entries live there (recorded in the provider).
 * - The legacy `_app` effects (zoom_level flag → html font-size, stored
 *   theme → html light/dark class) run here; the `preload` class removal
 *   was dropped (no ported CSS depends on it).
 */
export const Route = createFileRoute("/erp")({
  head: () => ({
    meta: [
      {
        title: "BlueVoid ERP",
      },
    ],
  }),
  component: ErpLayout,
})

function ErpLayout() {
  // `no-ui` is not part of any route's search schema — read it raw (same
  // pattern as useMultiTabsState).
  const search: Record<string, unknown> = useSearch({ strict: false })
  const noUi = search["no-ui"] === "1"

  // Legacy `_app` ran `dayjs.locale(router.locale)` on every render (stage C
  // addition): the active locale drives dayjs locale data (weekday names /
  // first-day-of-week in the calendar) and the locale cookie is the new
  // app's counterpart of Next's `router.locale`. Runs in an effect (not
  // during render) — the calendar reads localeData in its own effects after
  // mount, so the ordering is equivalent.
  const { locale } = useLocale()
  useEffect(() => {
    dayjs.locale(locale)
  }, [locale])

  useEffect(() => {
    // zoom_level flag → html font-size (legacy _app effect)
    try {
      // TODO PC16: `?? ""` fed JSON.parse an empty string — measured 2 noise
      // lines ("[erp layout]: could not load flags" + the SyntaxError) on
      // every fresh load with no flags stored. `"{}"` parses to the same
      // "no flags" result the catch branch produced.
      const userFlags: unknown = JSON.parse(localStorage.getItem("flags") ?? "{}")
      const rootFlags = (userFlags as { root?: { zoom_level?: unknown } }).root
      if (typeof rootFlags?.zoom_level === "string") {
        const html = document.getElementsByTagName("html")[0]
        if (html) {
          const zoomLevel = Number.parseInt(rootFlags.zoom_level) || 0
          html.style.fontSize = `${16 + zoomLevel * 2}px`
        }
      }
    } catch (err) {
      console.log("[erp layout]: could not load flags", err)
    }
    // initialize theme (legacy _app + LayoutAuth effects)
    const theme = localStorage.getItem("user-theme")
    const htmlElement = document.querySelector("html")
    htmlElement?.classList.add(theme === "0" ? "light" : "dark")
  }, [])

  const content = (
    <ErrorBoundary fallback={<h1>Application crashed</h1>}>
      <Outlet />
    </ErrorBoundary>
  )

  return (
    <UserContextProvider>
      <TooltipProvider>
        {noUi ? (
          // Legacy LayoutAuth: bare main, no navigation chrome.
          <main className="min-h-screen transition-all">{content}</main>
        ) : (
          // 6.9: the app-wide shortcut layer mounts on the FULL chrome only —
          // the ?no-ui=1 focused-window popups carry no Navigation/Header and
          // get no bindings (useAppShortcut no-ops without a provider).
          // 6.6: the guided welcome mounts alongside it (same full-chrome
          // posture — the first-run trigger + the Header/Settings entries).
          <ShortcutsProvider>
            <WelcomeGuideProvider>
              <LayoutERP>{content}</LayoutERP>
            </WelcomeGuideProvider>
          </ShortcutsProvider>
        )}
        <Toaster />
      </TooltipProvider>
    </UserContextProvider>
  )
}
