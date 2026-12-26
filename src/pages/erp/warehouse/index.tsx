import ApiList from "@/components/ApiList/ApiList";
import { products } from "@/server/db/schemas";
import _ from "lodash";

const columns = ["name"];
const columnsExpanded = Object.keys(products).filter(
  (v) => !v.endsWith("ById"),
);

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
      {/* <img
        src="/assets/cardboard-box-with-lid-svgrepo-com.svg"
        className="h-64 w-64"
      /> */}
    </div>
  );
}

export default WarehousePage;
