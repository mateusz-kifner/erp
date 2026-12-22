import { useEffect } from "react"
import { createFileRoute, Outlet } from "@tanstack/react-router"

/**
 * The `/auth` shell — the ported counterpart of the legacy
 * `components/layout/LayoutAuth.tsx` (the layout the legacy
 * `pages/_app.tsx` rendered for every non-`/erp` path).
 *
 * Port decisions (recorded):
 * - The legacy theme-init effect (stored `user-theme` -> html
 *   light/dark class) runs here, same as the /erp shell's copy of it.
 * - The legacy `preload` class removal (200ms timeout) is DROPPED —
 *   the routes/erp.tsx precedent: no ported CSS depends on it.
 * - The legacy `<Head><title>BlueVoid ERP</title>` became this
 *   route's head (the legacy auth pages had no per-page titles).
 */
export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      {
        title: "BlueVoid ERP",
      },
    ],
  }),
  component: AuthLayout,
})

function AuthLayout() {
  useEffect(() => {
    // initialize theme (legacy LayoutAuth effect)
    const theme = localStorage.getItem("user-theme")
    const htmlElement = document.querySelector("html")
    htmlElement?.classList.add(theme === "0" ? "light" : "dark")
  }, [])

  return (
    <div>
      <main className="min-h-screen transition-all">
        <Outlet />
      </main>
    </div>
  )
}
