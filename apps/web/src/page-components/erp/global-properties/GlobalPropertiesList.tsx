// Ported from the legacy app
// (src/page-components/erp/global-properties/GlobalPropertiesList.tsx).
//
// Recorded bug fix (stage C decision): the legacy list used
// `columns = ["firstname", "lastname"]` — the same copy-paste from the
// customer list that stage B fixed in the expense list; the
// global_properties table has no such columns, so the legacy list rendered
// two EMPTY columns. Fixed to the table's actual column (`name`, matching
// the list's `filterKeys`).
//
// Recorded bug fix #2 (stage C): the legacy list also used ApiList's
// DEFAULT sort `{ id: "updatedAt" }`, but `global_properties` has no
// `updatedAt` column (legacy schema included) — so the default sort
// compiled to `order by  desc` and the list query 500'd, leaving the list
// silently empty. This latent legacy bug never surfaced because the page is
// only reachable from the (unported) settings button. Fixed by sorting on
// `name` (the column the list filters on), so the list renders real rows.
// The rest is faithful; `useRouter` -> `useNavigate`, schema from
// @bluevoid/global-property.
import { useNavigate } from "@tanstack/react-router"

import ApiList from "@/components/ApiList"
import type { RouterNames } from "@/lib/trpc"
import { global_properties } from "@bluevoid/global-property/schema"
import navigationData from "@/components/layout/Navigation/navigationData"
import Button from "@/components/ui/Button"
import { IconPlus } from "@tabler/icons-react"

const entryName: RouterNames = "globalProperty"

// NOTE (faithful): navigationData has no "globalProperty" key (legacy also
// had none — the page is reached from settings, not the nav), so gradient
// is undefined and selectedColor stays undefined, exactly like legacy.
const gradient =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient

const color =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient?.to

const gradientCSS = `linear-gradient(${gradient?.deg ?? 0}deg, ${
  gradient ? `${gradient.to}33` : color
},${gradient ? `${gradient.from}33` : color} )`

const columns = ["name"]
const columnsExpanded = Object.keys(global_properties).filter(
  (v) => !v.endsWith("ById"),
)

interface GlobalPropertiesListProps {
  selectedId: number | null
  onAddElement?: () => void
}

const GlobalPropertiesList = ({
  selectedId,
  onAddElement,
}: GlobalPropertiesListProps) => {
  const navigate = useNavigate()

  return (
    <ApiList
      columns={columns}
      columnsExpanded={columnsExpanded}
      filterKeys={["name"]}
      initialSort={{ id: "name", desc: false }}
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

export default GlobalPropertiesList
