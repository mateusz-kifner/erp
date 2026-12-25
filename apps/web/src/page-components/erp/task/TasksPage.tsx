// Ported from the legacy `src/pages/erp/task/index.tsx` (Next.js page).
//
// Same route-level extraction as ProductsPage/OrdersPage: the
// `createRedirectByRole("employee")` getServerSideProps became the route
// `beforeLoad` gate (src/server/rbac.ts), and the `?id=` /
// `/erp/task/:id` duality became route search validation + a `$id`
// wrapper — the page takes `id` as a prop.
//
// Recorded port deviations (lint hygiene / dead code, no behavior
// change):
// - The legacy file imported IconList without using it — dropped.
// - The legacy `label` local (`_.capitalize(t.task.plural)`) was dead —
//   never rendered; dropped along with its lodash import and the
//   `entryName` constant.
// - The dead `?? "[NAME NOT SET] ..."` right operand in the spreadsheet
//   metadata key was unreachable (a template literal is never nullish) —
//   dropped exactly like the stage-A OrdersPage port.
// - The legacy list (`<List .../>`) is COMMENTED OUT in legacy behind a
//   "TODO: Fix This" marker — kept as a comment for faithfulness; the
//   session.me query and pagination it fed are kept too (they run in
//   legacy exactly the same way).
import { useId, useState } from "react"

import {
  IconCheck,
  IconColorSwatch,
  IconMail,
  IconNotebook,
  IconRefresh,
  IconRuler2,
  IconSortAscending,
  IconSortDescending,
  IconTable,
} from "@tabler/icons-react"

import SpreadsheetView from "@/components/Spreadsheet/SpreadsheetView"
import verifyMetadata from "@/components/Spreadsheet/verifyMetadata"
import Workspace from "@/components/layout/Workspace"
import Button from "@/components/ui/Button"
import { Input } from "@/components/ui/Input"
import Pagination from "@/components/ui/Pagination"
import { useTranslation } from "@bluevoid/i18n"
import OrderMessagesView from "@/page-components/erp/order/OrderMessagesView"
import TaskView from "@/page-components/erp/task/TaskView"
import { trpc } from "@/lib/trpc"
import sortObjectByDateOrNull from "@/utils/sortObjectByDateOrNull"
import { useToggle } from "@mantine/hooks"
import api from "@/hooks/api"
import NavigationPortal from "@/components/layout/Navigation/NavigationPortal"

const itemsPerPage = 10

// TODO: Fix This (legacy marker, kept verbatim)

interface TasksPageProps {
  id: number | null
}

const TasksPage = ({ id }: TasksPageProps) => {
  const { data } = trpc.session.me.useQuery()
  const uuid = useId()
  const t = useTranslation()
  const [sortOrder, toggleSortOrder] = useToggle<"asc" | "desc">([
    "asc",
    "desc",
  ])
  const [query, setQuery] = useState("")

  const { data: orderData } = api.order.useGetById(id)
  const { data: productsData } = api.order.useGetRelatedProducts(id)
  const { data: spreadsheetData } = api.order.useGetRelatedSpreadsheets(id)

  const childrenMetadata = [
    { label: "Właściwości", icon: IconNotebook },
    { label: "E-maile", icon: IconMail },
    ...(spreadsheetData
      ? spreadsheetData.map((sheet) => ({
          label: sheet.name ?? `[${t.sheet}]`,
          icon: IconTable,
        }))
      : []),
  ]

  const metadata = productsData
    ? productsData?.reduce((prev: Record<string, { id: number }>, next) => {
        // The legacy `?? "[NAME NOT SET] ..."` right operand was
        // unreachable (a template literal is never nullish) — the key is
        // always `${name}:${id}`, "undefined" and all when name is null.
        // Behavior preserved, dead branch dropped (TS2869), same as the
        // stage-A OrdersPage port.
        prev[`${next.name}:${next.id}`] = {
          id: next.id,
        }
        return prev
      }, {})
    : {}
  // Legacy kept the page VALUE for the (commented-out) List slicing; only
  // the setter is live (Pagination). Destructuring the value would trip
  // noUnusedLocals — the pagination state behaves identically.
  const [, setPage] = useState(1)
  // Case-insensitive needle (TODO PC6): every other search surface in the
  // app matches without regard to case — the global search and the order
  // list filter go through SQL `ilike` — but this client-side filter
  // compared the raw strings, so an uppercase query ("FOLIA") reported
  // zero tasks over data that exists. The fault is verbatim duplicated in
  // the legacy src/ copy; both trees change in this commit.
  const needle = query.toLowerCase()
  const filteredOrders =
    data?.orders
      .filter(
        (val) =>
          (val.name?.toLowerCase().includes(needle) ||
            val.notes?.toLowerCase().includes(needle)) &&
          !val.name?.startsWith("Szablon")
      )
      .sort(sortObjectByDateOrNull("dateOfCompletion", sortOrder)) ?? []

  const totalPages = Math.ceil((filteredOrders.length ?? 1) / itemsPerPage)

  return (
    <div className="flex gap-4">
      <NavigationPortal>
        <div className="relative flex grow flex-col gap-2 p-4">
          <div className="flex flex-col gap-2">
            <div className="flex gap-3 px-2.5">
              <div className="flex">
                <Button
                  size="icon"
                  variant="outline"
                  className="h-9 w-9 rounded-full border-gray-400 p-1 text-gray-700 dark:border-stone-600 dark:text-stone-400"
                  onClick={() => toggleSortOrder()}
                >
                  {sortOrder === "asc" ? (
                    <IconSortDescending />
                  ) : (
                    <IconSortAscending />
                  )}
                </Button>
              </div>
              {/* 6.5 B4 (plan C8): the raw legacy input (rounded-full/
                  border-gray-400/bg-white, sky-600 focus) becomes the
                  Input primitive — token styling (recorded delta, plan
                  §7.4); the h-9 height matches the flanking icon
                  buttons. The legacy px-4 becomes the primitive's px-3. */}
              <Input
                name={`search${uuid}`}
                id={`search${uuid}`}
                className="h-9"
                type="text"
                onChange={(value) => setQuery(value.target.value)}
                placeholder={`${t.search}...`}
              />
              <Button
                size="icon"
                variant="outline"
                className="h-9 w-9 rounded-full border-gray-400 p-1 text-gray-700 dark:border-stone-600 dark:text-stone-400"
                onClick={() => {
                  // refetch()
                  // onRefresh?.();
                }}
              >
                <IconRefresh />
              </Button>
            </div>
          </div>
          <div className="flex flex-grow flex-col">
            {/* <List
              // ListItem={OrderListItem}
              data={filteredOrders.filter(
                (val, index) =>
                  index >= (page - 1) * itemsPerPage &&
                  index < page * itemsPerPage,
              )}
              onChange={(val) => {
                router.push(`/erp/task/${val.id}`).catch(console.log);
              }}
              selectedId={id}
            /> */}
          </div>
          <Pagination
            totalPages={totalPages}
            initialPage={1}
            onPageChange={setPage}
          />
        </div>
      </NavigationPortal>
      <Workspace childrenMetadata={id !== null ? childrenMetadata : []}>
        {id !== null && (
          <div className="relative flex flex-col gap-4 p-4">
            <TaskView id={id} />
          </div>
        )}
        <div className="relative p-4">
          {orderData && <OrderMessagesView orderId={orderData.id} />}
        </div>
        {spreadsheetData?.map((val, index) => (
          <SpreadsheetView
            key={`${uuid}spreadsheet:${index}:`}
            id={val.id}
            metadata={metadata}
            metadataVisuals={[
              { icon: IconColorSwatch, label: "Color" },
              { icon: IconRuler2, label: "Size" },
            ]}
            metadataActions={[
              {
                icon: IconCheck,
                label: "Sprawdź poprawność pól",
                action: verifyMetadata,
              },
            ]}
          />
        ))}
      </Workspace>
    </div>
  )
}

export default TasksPage
