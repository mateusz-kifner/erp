import { useEffect } from "react"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"

import { requireEmployee } from "@/server/rbac"

/**
 * `/erp` — ported from the legacy `pages/erp/index.tsx`: a role-gated
 * interstitial ("employee" gSSP → beforeLoad requireEmployee) that
 * client-side pushes to `/erp/task`.
 *
 * Port decision (recorded, stage A): the redirect page is ported
 * faithfully (instead of leaving `/erp` as an empty layout shell) because
 * the navigation links to `/erp`. At stage A the target `/erp/task` was
 * unported and 404ed; the stage-B task port made it a real route, so the
 * push now lands on the task page (typed `to` instead of `href`).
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
  // TanStack equivalent. Typed `to` — /erp/task is a registered route
  // since the stage-B task port.
  useEffect(() => {
    void navigate({ to: "/erp/task" })
  }, [navigate])

  return (
    <div className="flex justify-center pt-10 font-bold">Redirecting...</div>
  )
}
