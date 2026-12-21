// Subpath import: the "@" barrel re-exports the router/service, which
// reach getDb() — importing it here would bundle the postgres driver
// into the browser (Buffer is not defined).
import { addressToString } from "@bluevoid/address/utils"
import dayjs from "dayjs"
import { cn } from "@/utils/cn"
import api from "@/hooks/api"

export const DateValueTransformer = ({ value }: { value?: any }) =>
  value instanceof Date
    ? dayjs(value).format("LT L").toString()
    : "[ Unknown date format ]"

export const AddressIdValueTransformer = ({ value }: { value?: any }) => {
  const { data } = api.address.useGetById(value)

  return (
    <div className="text-xs whitespace-normal">{addressToString(data)}</div>
  )
}

export const BooleanValueTransformer = ({ value }: { value?: any }) =>
  value !== undefined ? (
    <div
      className={cn(
        "w-10 rounded-md p-0.5 text-center",
        value ? "bg-green-700" : "bg-red-700"
      )}
    >
      {value ? "Tak" : "Nie"}
    </div>
  ) : (
    "Not set"
  )
