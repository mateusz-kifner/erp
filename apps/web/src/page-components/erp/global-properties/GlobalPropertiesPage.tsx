// Ported from the legacy `src/pages/erp/global-properties/index.tsx`
// (Next.js page).
//
// Same route-level extraction as ExpensePage: the
// `createRedirectByRole("manager")` getServerSideProps became the route
// `beforeLoad` gate (src/server/rbac.ts `requireManager`), and the `?id=` /
// `/erp/global-properties/:id` duality became route search validation + a
// `$id` wrapper — the page takes `id` as a prop.
//
// Reachability note (recorded, stage C): like legacy, this page is NOT in
// the navigation data — legacy reached it from the settings page button
// (`pages/erp/settings/index.tsx` pushes `/erp/global-properties`), which
// is unported until a later step 2 stage. Until then the route is reachable
// by direct URL only (same as legacy without the settings page).
import { useState } from "react"

import { IconNotebook } from "@tabler/icons-react"

import Workspace from "@/components/layout/Workspace"
import GlobalPropertiesAddModal from "@/page-components/erp/global-properties/GlobalPropertiesAddModal"
import GlobalPropertiesEditable from "@/page-components/erp/global-properties/GlobalPropertiesEditable"
import GlobalPropertiesList from "@/page-components/erp/global-properties/GlobalPropertiesList"
import NavigationPortal from "@/components/layout/Navigation/NavigationPortal"
import { useAppShortcut } from "@/lib/shortcuts/ShortcutsProvider"
import { useNavigate } from "@tanstack/react-router"

const entryName = "global-properties"

interface GlobalPropertiesPageProps {
  id: number | null
}

const GlobalPropertiesPage = ({ id }: GlobalPropertiesPageProps) => {
  const [openAddModal, setOpenAddModal] = useState<boolean>(false)

  // 6.9: Alt+N — this page's create action (the Add modal), the same state
  // the list's + button drives. No-op without the ShortcutsProvider.
  useAppShortcut("new", () => setOpenAddModal(true))

  const navigate = useNavigate()

  return (
    <div className="flex gap-4">
      <NavigationPortal>
        <div className="flex grow flex-col p-4">
          <GlobalPropertiesList
            selectedId={id}
            onAddElement={() => setOpenAddModal(true)}
          />
        </div>
      </NavigationPortal>
      <Workspace
        childrenMetadata={[{ label: "Właściwości", icon: IconNotebook }]}
      >
        <div className="relative flex flex-col gap-4 p-4">
          <GlobalPropertiesEditable id={id} />
        </div>
      </Workspace>
      <GlobalPropertiesAddModal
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

export default GlobalPropertiesPage
