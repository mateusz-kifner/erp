// dayjs global setup — ported from the legacy `src/pages/_app.tsx`, which
// extended dayjs once for the whole app. TanStack Start has no _app, so
// the extends live here and the /erp layout route imports this module
// (every dayjs consumer is an /erp page).
import dayjs from "dayjs"
import "dayjs/locale/pl"
import customParseFormat from "dayjs/plugin/customParseFormat"
import localizedFormat from "dayjs/plugin/localizedFormat"
import relativeTime from "dayjs/plugin/relativeTime"
import utc from "dayjs/plugin/utc"
import localeData from "dayjs/plugin/localeData"
import isToday from "dayjs/plugin/isToday"

dayjs.extend(customParseFormat)
dayjs.extend(localizedFormat)
dayjs.extend(relativeTime)
dayjs.extend(utc)
dayjs.extend(localeData)
dayjs.extend(isToday)

export default dayjs
