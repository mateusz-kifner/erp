// Ported from the legacy app
// (src/page-components/erp/expense/ExpenseList.tsx).
//
// Recorded bug fix (stage B decision): the legacy list used
// `columns = ["firstname", "lastname"]` — copy-pasted from the customer
// list; the expenses table has no such columns, so the legacy expense
// list rendered two EMPTY columns. Fixed to the expense's actual column
// (`name`, matching the list's `filterKeys`). The rest is faithful;
// `useRouter` -> `useNavigate`, schema from @bluevoid/expense/schema.
import { useNavigate } from "@tanstack/react-router"

import ApiList from "@/components/ApiList"
import type { RouterNames } from "@/lib/trpc"
import { expenses } from "@bluevoid/expense/schema"
import navigationData from "@/components/layout/Navigation/navigationData"
import Button from "@/components/ui/Button"
import { IconPlus } from "@tabler/icons-react"

const entryName: RouterNames = "expense"

const gradient =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient

const color =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient?.to

const gradientCSS = `linear-gradient(${gradient?.deg ?? 0}deg, ${
  gradient ? `${gradient.to}33` : color
},${gradient ? `${gradient.from}33` : color} )`

const columns = ["name"]
const columnsExpanded = Object.keys(expenses).filter((v) => !v.endsWith("ById"))

interface ExpenseListProps {
  selectedId: number | null
  onAddElement?: () => void
}

const ExpensesList = ({ selectedId, onAddElement }: ExpenseListProps) => {
  const navigate = useNavigate()

  return (
    <ApiList
      columns={columns}
      columnsExpanded={columnsExpanded}
      filterKeys={["name"]}
      entryName={entryName}
      selectedId={selectedId}
      selectedColor={gradient ? gradientCSS : undefined}
      onChange={(id: number) =>
        void navigate({ href: `/erp/${entryName}/${id}` })
      }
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
    />
  )
}

export default ExpensesList
