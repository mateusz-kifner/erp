import { useNavigate } from "@tanstack/react-router"

import { IconPlus } from "@tabler/icons-react"
import ApiList from "@/components/ApiList"
import Button from "@/components/ui/Button"
import type { RouterNames } from "@/lib/trpc"
import { orders } from "@bluevoid/order/schema"
// import OrderListItem from "./OrderListItem";

const entryName: RouterNames = "order"

// The legacy OrderList never passed `columns` (ApiList requires it — the
// legacy list crashed on undefined columns, another legacy break this port
// repairs). These mirror the legacy ProductList's pattern: show the name,
// expand to every non-FK column.
const columns = ["name"]
const columnsExpanded = Object.keys(orders).filter((v) => !v.endsWith("ById"))

export const orderListSearchParams = {
  filterKeys: ["name", "notes"],
  excludeKey: "name",
  excludeValue: "Szablon",
}

interface OrderListProps {
  selectedId: number | null
  onAddElement?: () => void
}

const OrdersList = ({ selectedId, onAddElement }: OrderListProps) => {
  const navigate = useNavigate()

  return (
    <ApiList
      // ListItem={OrderListItem}
      entryName={entryName}
      columns={columns}
      columnsExpanded={columnsExpanded}
      // Port fixes (recorded):
      // - the legacy `label` prop was dropped: ApiList has no `label` prop
      //   (legacy and ported alike) — it was silently ignored at runtime.
      // - the legacy `onAddElement`/`showAddButton`/`listItemProps` props
      //   were likewise not implemented by ApiList, so the legacy order
      //   list had no add button and no row links. The add button now
      //   renders through `rightSection` exactly like the legacy
      //   ProductList; the dead `listItemProps` are removed.
      selectedId={selectedId}
      onChange={(id: number) => {
        // Fixed during the port (recorded): the legacy handler was typed
        // `(val: { id: number })` and read `val.id`, but ApiList emits the
        // row ID as a bare number — the legacy row-click pushed
        // "/erp/order/undefined". This now matches the legacy ProductList,
        // which used the correct `(id: number)` form.
        void navigate({ href: `/erp/${entryName}/${id}` })
      }}
      rightSection={
        <Button
          size="icon"
          variant="outline"
          className="h-9 w-9 rounded-full p-1"
          onClick={onAddElement}
        >
          <IconPlus />
        </Button>
      }
      {...orderListSearchParams}
    />
  )
}

export default OrdersList
