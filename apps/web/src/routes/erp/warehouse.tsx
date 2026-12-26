import { createFileRoute } from "@tanstack/react-router"
import _ from "lodash"

import ApiList from "@/components/ApiList/ApiList"
import { products } from "@bluevoid/db/schema"

/**
 * `/erp/warehouse` — ported from the legacy `pages/erp/warehouse/index.tsx`.
 * No role gating: the legacy page had no `getServerSideProps`. (The legacy
 * page's commented-out cardboard-box image was dropped — the asset is not
 * referenced by any active code.)
 */
const columns = ["name"]
const columnsExpanded = Object.keys(products).filter((v) => !v.endsWith("ById"))

export const Route = createFileRoute("/erp/warehouse")({
  component: WarehousePage,
})

function WarehousePage() {
  return (
    <div className="bg-card p-3">
      <ApiList
        entryName="product"
        columns={columns}
        columnsExpanded={columnsExpanded}
        // TODO PC16: ApiList always renders the search box, but with no
        // filterKeys the query reached simpleSearch with keys=[] and
        // `or()` over an empty array collapsed to no WHERE clause — so
        // typing (even a no-match string) left every row on screen and the
        // box was inert (measured). Every sibling list passes filterKeys;
        // match the product list's so the rendered box actually filters.
        filterKeys={["name", "category", "description"]}
      />
    </div>
  )
}
