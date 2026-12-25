// Ported from the legacy `src/pages/erp/product/index.tsx` (Next.js page).
//
// Same route-level extraction as OrdersPage: the `createRedirectByRole
// ("employee")` getServerSideProps became the route `beforeLoad` gate
// (src/server/rbac.ts), and the `?id=` / `/erp/product/:id` duality became
// route search validation + a `$id` wrapper — the page takes `id` as a prop.
import { useState } from "react"

import { IconNotebook } from "@tabler/icons-react"

import Workspace from "@/components/layout/Workspace"
import ProductAddModal from "@/page-components/erp/product/ProductAddModal"
import ProductEditable from "@/page-components/erp/product/ProductEditable"
import ProductsList from "@/page-components/erp/product/ProductList"
import NavigationPortal from "@/components/layout/Navigation/NavigationPortal"
import { useAppShortcut } from "@/lib/shortcuts/ShortcutsProvider"
import { useNavigate } from "@tanstack/react-router"

interface ProductsPageProps {
  id: number | null
}

const ProductsPage = ({ id }: ProductsPageProps) => {
  const [openAddModal, setOpenAddModal] = useState<boolean>(false)

  // 6.9: Alt+N — this page's create action (the Add modal), the same state
  // the list's + button drives. No-op without the ShortcutsProvider.
  useAppShortcut("new", () => setOpenAddModal(true))

  const navigate = useNavigate()

  return (
    <div className="flex gap-4">
      <NavigationPortal>
        <div className="flex grow flex-col p-4">
          <ProductsList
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
            <ProductEditable id={id} />
          </div>
        )}
      </Workspace>
      <ProductAddModal
        opened={openAddModal}
        onClose={(newId?: number) => {
          setOpenAddModal(false)
          newId !== undefined &&
            void navigate({ href: `/erp/product/${newId}` })
        }}
      />
    </div>
  )
}

export default ProductsPage
