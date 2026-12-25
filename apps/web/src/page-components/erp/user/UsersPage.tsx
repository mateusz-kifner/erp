// Ported from the legacy `src/pages/erp/user/index.tsx` (Next.js page).
//
// Route-level extraction — routes/erp/user/index.tsx is the thin route
// (same pattern as CustomersPage). Port decisions (recorded):
//
// - GATING: legacy `getServerSideProps = createRedirectByRole("manager")`
//   became the route `beforeLoad` gate (requireManager, src/server/rbac.ts).
// - `useRouter` -> `useNavigate` (TanStack Router); the `?id=` search and
//   the `/erp/user/:id` path param arrive as the `id` prop (string — user
//   ids are varchar(255), NOT the numeric customer ids).
// - The legacy file imported IconList without using it — dropped (the new
//   app's lint rejects unused imports; same record as CustomersPage).
// - The hardcoded Polish "Właściwości" workspace metadata label is kept
//   (legacy never i18n'd it).
import { useState } from "react"

import { IconNotebook } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"

import Workspace from "@/components/layout/Workspace"
import UserAddModal from "@/page-components/erp/user/UserAddModal"
import UserEditable from "@/page-components/erp/user/UserEditable"
import UsersList from "@/page-components/erp/user/UserList"
import NavigationPortal from "@/components/layout/Navigation/NavigationPortal"
import { useAppShortcut } from "@/lib/shortcuts/ShortcutsProvider"

const entryName = "user"

interface UsersPageProps {
  id: string | null
}

const UsersPage = ({ id }: UsersPageProps) => {
  const [openAddModal, setOpenAddModal] = useState(false)

  // 6.9: Alt+N — this page's create action (the Add modal), the same state
  // the list's + button drives. No-op without the ShortcutsProvider.
  useAppShortcut("new", () => setOpenAddModal(true))

  const navigate = useNavigate()

  return (
    <div className="flex gap-4">
      <NavigationPortal>
        <div className="flex grow flex-col p-4">
          <UsersList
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
            <UserEditable id={id} />
          </div>
        )}
      </Workspace>
      <UserAddModal
        opened={openAddModal}
        onClose={(newId?: string) => {
          setOpenAddModal(false)
          newId !== undefined &&
            void navigate({ href: `/erp/${entryName}/${newId}` })
        }}
      />
    </div>
  )
}

export default UsersPage
