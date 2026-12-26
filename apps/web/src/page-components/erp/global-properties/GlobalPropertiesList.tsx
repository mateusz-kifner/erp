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
//
// Recorded bug fix #3 (PC23): the row-click `onChange` built its URL from
// `entryName`, but `entryName` is the tRPC ROUTER key ("globalProperty"),
// not the route path — so every row click navigated to `/erp/globalProperty/
// <id>`, a route that does not exist (the detail route is
// `/erp/global-properties/$id`), and hit the 404 page instead of the
// detail (measured live: clicking "kolory" -> /erp/globalProperty/2 -> 404).
// The sibling lists get away with `/erp/${entryName}/${id}` only because
// their router key equals their route path; global-properties is the one
// page where they differ (camelCase router vs kebab-case route). The
// AddModal flow already used the kebab path (GlobalPropertiesPage's own
// `entryName`), which is why create-then-open worked while clicking an
// existing row did not. Fixed to navigate to the kebab route path; the
// identical fault sits verbatim in the legacy list and is fixed there too.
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
        void navigate({ href: `/erp/global-properties/${id}` })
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
