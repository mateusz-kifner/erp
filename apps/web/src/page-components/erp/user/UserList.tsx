// Ported from the legacy app (src/page-components/erp/user/UserList.tsx).
//
// Port decisions (recorded):
//
// - `useRouter` -> `useNavigate` (TanStack Router); the `users` schema
//   comes from @bluevoid/user/schema (the legacy `@/server/db/schemas`
//   barrel — same source as CustomerList's @bluevoid/customer/schema).
// - The legacy `onChange` was typed `(id: number)` even though user ids
//   are varchar(255) STRINGS — the same loose typing ApiList's prop
//   carries (`(val: number) => void`, fed the raw `row.id` at runtime).
//   Kept as-is: the template literal carries whatever the row id is, so
//   string UUIDs navigate correctly (runtime-identical to legacy).
// - The `user` navigation entry has no gradient (navigationData.tsx), so
//   `selectedColor` stays undefined — faithful to legacy.
import { useNavigate } from "@tanstack/react-router"

import ApiList from "@/components/ApiList"
import type { RouterNames } from "@/lib/trpc"
import { users } from "@bluevoid/user/schema"
import navigationData from "@/components/layout/Navigation/navigationData"
import Button from "@/components/ui/Button"
import { IconPlus } from "@tabler/icons-react"

const entryName: RouterNames = "user"

const gradient =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient

const color =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient?.to

const gradientCSS = `linear-gradient(${gradient?.deg ?? 0}deg, ${
  gradient ? `${gradient.to}33` : color
},${gradient ? `${gradient.from}33` : color} )`

const columns = ["name"]
const columnsExpanded = Object.keys(users).filter((v) => !v.endsWith("ById"))

interface UserListProps {
  selectedId: string | null
  onAddElement?: () => void
}

const UsersList = ({ selectedId, onAddElement }: UserListProps) => {
  const navigate = useNavigate()

  return (
    <ApiList
      columns={columns}
      columnsExpanded={columnsExpanded}
      filterKeys={["name", "email"]}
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

export default UsersList
