// Ported from the legacy `src/pages/erp/customer/index.tsx` (Next.js page).
//
// Same route-level extraction as ProductsPage/OrdersPage: the
// `createRedirectByRole("employee")` getServerSideProps became the route
// `beforeLoad` gate (src/server/rbac.ts), and the `?id=` /
// `/erp/customer/:id` duality became route search validation + a `$id`
// wrapper — the page takes `id` as a prop. The legacy file imported
// IconList without using it — dropped (the new app's lint rejects unused
// imports).
import { useState } from "react"

import { IconNotebook } from "@tabler/icons-react"

import Workspace from "@/components/layout/Workspace"
import CustomerAddModal from "@/page-components/erp/customer/CustomerAddModal"
import CustomerEditable from "@/page-components/erp/customer/CustomerEditable"
import CustomersList from "@/page-components/erp/customer/CustomerList"
import NavigationPortal from "@/components/layout/Navigation/NavigationPortal"
import { useAppShortcut } from "@/lib/shortcuts/ShortcutsProvider"
import { useNavigate } from "@tanstack/react-router"

const entryName = "customer"

interface CustomersPageProps {
  id: number | null
}

const CustomersPage = ({ id }: CustomersPageProps) => {
  const [openAddModal, setOpenAddModal] = useState<boolean>(false)

  // 6.9: Alt+N — this page's create action (the Add modal), the same state
  // the list's + button drives. No-op without the ShortcutsProvider.
  useAppShortcut("new", () => setOpenAddModal(true))

  const navigate = useNavigate()

  return (
    <div className="flex gap-4">
      <NavigationPortal>
        <div className="flex grow flex-col p-4">
          <CustomersList
            selectedId={id}
            onAddElement={() => setOpenAddModal(true)}
          />
        </div>
      </NavigationPortal>
      <Workspace
        childrenMetadata={
          id !== null ? [{ label: "Właściwości", icon: IconNotebook }] : []
        }
      >
        {id !== null && (
          <div className="relative flex flex-col gap-4 p-4">
            <CustomerEditable id={id} />
          </div>
        )}
      </Workspace>
      <CustomerAddModal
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

export default CustomersPage
