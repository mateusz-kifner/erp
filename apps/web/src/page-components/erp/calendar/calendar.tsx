// Ported 1:1 from the legacy app
// (src/page-components/erp/calendar/calendar.tsx).
//
// Calendar is a VIEW-ONLY domain: it owns no tables and no tRPC router —
// it reads `order.getByCompletionDateRange` (stage-C decision, recorded in
// the commit body: no feature package needed; the UI lives with the page
// like every other ported domain, and the data dependency is the order
// router). Changes vs legacy: `useRouter` -> TanStack navigation is NOT
// needed here (no navigation); imports repointed to the new app's trpc /
// i18n / flag modules.
import { useTranslation } from "@bluevoid/i18n"
import Button from "@/components/ui/Button"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/ToggleGroup"
import type { OrderWithoutRelations } from "@bluevoid/order"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

import {
  IconCalendarMonth,
  IconCalendarWeek,
  IconCrown,
  IconUser,
} from "@tabler/icons-react"
import dayjs from "dayjs"
import { useState } from "react"
import CalendarMonth from "./calendar/CalendarMonth"
import CalendarWeek from "./calendar/CalendarWeek"
import { useFlag } from "@/hooks/useFlag"

// TODO: fix corners in month table
function CalendarView() {
  const t = useTranslation()
  const { flags } = useFlag("calendar")

  const [currentMonth, setCurrentMonth] = useState(dayjs())
  const [mode, setMode] = useState<"month" | "week">(
    flags?.default_view_mode ?? "month",
  )
  const [dataMode, setDataMode] = useState<"user" | "all">(
    flags?.default_data_source ?? "user",
  )

  const { data } = trpc.order.getByCompletionDateRange.useQuery({
    rangeStart: currentMonth.startOf("month").format("YYYY-MM-DD HH:mm:ss"),
    // The router filters with gte/lte, both inclusive against a DATE column,
    // so the end must be the month's last day: "start of next month" (the old
    // value) pulled the 1st's orders into this month, duplicating them on the
    // day-1 cell (they also showed on the next month's day-1 cell).
    rangeEnd: currentMonth.endOf("month").format("YYYY-MM-DD HH:mm:ss"),
    currentUserOnly: dataMode === "user",
  })

  const ordersByDay =
    data?.reduce(
      (
        arr: Array<Array<OrderWithoutRelations>>,
        val: OrderWithoutRelations,
      ) => {
        if (val.dateOfCompletion === null) return arr
        const index = Number.parseInt(dayjs(val.dateOfCompletion).format("DD"))
        if (arr[index] === undefined) {
          arr[index] = [val]
        } else {
          arr[index]?.push(val)
        }

        return arr
      },
      [] as Array<Array<OrderWithoutRelations>>,
    ) ?? []

  return (
    <div className="flex flex-grow flex-col gap-2">
      <div className="flex gap-3">
        {/* 6.5 B5 (plan C6): the hand-rolled month/week button pair
            becomes a ToggleGroup (registry radix-vega — landed in B1):
            type="single" brings the radio semantics + roving focus, and
            the items gain accessible names (the new month_view/
            week_view i18n keys, en+pl in the same commit). spacing={0}
            + variant="outline" reproduce the old joined segmented look
            (the primitive's data-spacing=0 handling: no gap, joined
            borders, outer rounded corners, shadow-xs). Recorded deltas
            (plan §7.5/§8 risk 3): the active state bg-sky-700/25 → the
            token data-[state=on]:bg-muted; the icon-only items are
            pinned to w-10 px-0 (the old Button icon square — h-10 w-10;
            the toggle's default height h-10 is unchanged). The dataMode
            (user/all) pair below is NOT part of the plan's adjudication
            — left as-is (residual observation, stage report). */}
        <ToggleGroup
          type="single"
          value={mode}
          onValueChange={(val) => {
            // type="single" fires "" when the selected item is clicked
            // again — the mode never leaves month|week, so ignore it.
            if (val === "month" || val === "week") setMode(val)
          }}
          variant="outline"
          spacing={0}
        >
          <ToggleGroupItem value="month" aria-label={t.month_view} className="w-10 px-0">
            <IconCalendarMonth />
          </ToggleGroupItem>
          <ToggleGroupItem value="week" aria-label={t.week_view} className="w-10 px-0">
            <IconCalendarWeek />
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="flex gap-0">
          <Button
            size="icon"
            variant="outline"
            className={cn(
              "rounded-r-none",
              dataMode === "user" && "bg-sky-700/25",
            )}
            onClick={() => {
              setDataMode("user")
            }}
          >
            <IconUser />
          </Button>
          <Button
            size="icon"
            variant="outline"
            className={cn(
              "rounded-l-none border-l-none",
              dataMode === "all" && "bg-sky-700/25",
            )}
            onClick={() => {
              setDataMode("all")
            }}
          >
            <IconCrown />
          </Button>
        </div>
      </div>
      {mode === "month" && (
        <CalendarMonth
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          orders={ordersByDay}
        />
      )}
      {mode === "week" && (
        <CalendarWeek
          currentMonth={currentMonth}
          setCurrentMonth={setCurrentMonth}
          orders={ordersByDay}
        />
      )}
    </div>
  )
}

export default CalendarView
