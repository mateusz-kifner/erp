import { useEffect } from "react"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"

import { requireEmployee } from "@/server/rbac"

/**
 * `/erp` — ported from the legacy `pages/erp/index.tsx`: a role-gated
 * interstitial ("employee" gSSP → beforeLoad requireEmployee) that
 * client-side pushes to `/erp/task`.
 *
 * Port decision (recorded): the legacy redirect target `/erp/task` belongs
 * to the task domain and is NOT ported yet, so it 404s for now — same
 * known limitation as the other unported navigation entries. The redirect
 * page is ported faithfully anyway (instead of leaving `/erp` as an empty
 * layout shell) because the navigation links to `/erp`.
 */
export const Route = createFileRoute("/erp/")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: ErpIndexPage,
})

function ErpIndexPage() {
  const navigate = useNavigate()

  // Legacy: `void router.push("/erp/task")` in a depless useEffect (fires
  // on every render); the single navigate effect below is the faithful
  // TanStack equivalent. `href` (not `to`) because /erp/task is not ported
  // and therefore not in the typed route tree — an unknown href renders the
  // notFound route, same 404 the legacy push produced.
  useEffect(() => {
    void navigate({ href: "/erp/task" })
  }, [navigate])

  return (
    <div className="flex justify-center pt-10 font-bold">Redirecting...</div>
  )
}
