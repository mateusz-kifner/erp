import { createFileRoute, redirect } from "@tanstack/react-router"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/Card"
import CalendarView from "@/page-components/erp/calendar/calendar"
import { requireEmployee } from "@/server/rbac"
import { useTranslation } from "@bluevoid/i18n"

/**
 * `/erp/calendar` — ported from the legacy `pages/erp/calendar/index.tsx`
 * (single index page, no `[id]` route — same single-file route shape as
 * warehouse). The legacy `getServerSideProps = createRedirectByRole("employee")`
 * became the `beforeLoad` gate below (src/server/rbac.ts).
 *
 * Structure decision (recorded, stage C): calendar is a VIEW-ONLY domain —
 * no tables, no tRPC router of its own; it reads `order.getByCompletionDateRange`.
 * So there is no feature package; the page body stays inline here (warehouse
 * precedent) and the CalendarView component tree lives in
 * page-components/erp/calendar/ like every other ported domain's UI.
 */
export const Route = createFileRoute("/erp/calendar")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: CalendarPage,
})

function CalendarPage() {
  const t = useTranslation()
  return (
    <div className="flex h-[calc(100vh-3.5rem)] gap-4 p-3">
      <Card className="flex flex-grow flex-col">
        <CardHeader>
          <CardTitle>{t.calendar}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-grow flex-col">
          <CalendarView />
        </CardContent>
      </Card>
    </div>
  )
}
