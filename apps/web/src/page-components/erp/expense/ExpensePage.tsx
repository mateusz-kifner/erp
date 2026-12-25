// Ported from the legacy `src/pages/erp/expense/index.tsx` (Next.js page).
//
// Same route-level extraction as ProductsPage/OrdersPage: the
// `createRedirectByRole("employee")` getServerSideProps became the route
// `beforeLoad` gate (src/server/rbac.ts), and the `?id=` /
// `/erp/expense/:id` duality became route search validation + a `$id`
// wrapper — the page takes `id` as a prop. Legacy detail: the expense
// page mounts ExpenseEditable UNCONDITIONALLY (unlike product/order,
// which guard on `id !== null`) — kept faithful; with no id the editable
// renders its "Brak danych" state.
import { useState } from "react"

import { IconNotebook } from "@tabler/icons-react"

import Workspace from "@/components/layout/Workspace"
import ExpenseAddModal from "@/page-components/erp/expense/ExpenseAddModal"
import ExpenseEditable from "@/page-components/erp/expense/ExpenseEditable"
import ExpensesList from "@/page-components/erp/expense/ExpenseList"
import NavigationPortal from "@/components/layout/Navigation/NavigationPortal"
import { useAppShortcut } from "@/lib/shortcuts/ShortcutsProvider"
import { useNavigate } from "@tanstack/react-router"

const entryName = "expense"

interface ExpensePageProps {
  id: number | null
}

const ExpensePage = ({ id }: ExpensePageProps) => {
  const [openAddModal, setOpenAddModal] = useState<boolean>(false)

  // 6.9: Alt+N — this page's create action (the Add modal), the same state
  // the list's + button drives. No-op without the ShortcutsProvider.
  useAppShortcut("new", () => setOpenAddModal(true))

  const navigate = useNavigate()

  return (
    <div className="flex gap-4">
      <NavigationPortal>
        <div className="flex grow flex-col p-4">
          <ExpensesList
            selectedId={id}
            onAddElement={() => setOpenAddModal(true)}
          />
        </div>
      </NavigationPortal>
      <Workspace
        childrenMetadata={[{ label: "Właściwości", icon: IconNotebook }]}
      >
        <div className="relative flex flex-col gap-4 p-4">
          <ExpenseEditable id={id} />
        </div>
      </Workspace>
      <ExpenseAddModal
        opened={openAddModal}
        onClose={(newId?: number) => {
          setOpenAddModal(false)
          newId !== undefined &&
            void navigate({ href: `/erp/${entryName}/${newId}` })
        }}
      />
    </div>
  )
}

export default ExpensePage
