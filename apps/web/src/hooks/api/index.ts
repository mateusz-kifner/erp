// Ported from the legacy `src/hooks/api/index.ts`, trimmed to the modules
// the ported pages (product, order, warehouse + their components) use.
// The legacy barrel also carried file/user — those tRPC routers are not
// mounted yet (later step 2 stages), so their hook modules were left
// behind; add them back here when those domains port. `expense` came
// back with the stage-B expense port.
import apiAddress from "./address"
import apiCustomer from "./customer"
import apiExpense from "./expense"
import apiGlobalProperty from "./global_property"
import apiOrder from "./order"
import apiProduct from "./product"
import apiSpreadsheet from "./spreadsheet"

const api = {
  address: apiAddress,
  customer: apiCustomer,
  expense: apiExpense,
  globalProperty: apiGlobalProperty,
  order: apiOrder,
  product: apiProduct,
  spreadsheet: apiSpreadsheet,
}

export default api
