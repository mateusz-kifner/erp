// Ported from the legacy app (src/components/Flags/FlagSettingEnum.tsx) —
// stage F (settings group). `useTranslation` comes from @bluevoid/i18n (the
// ported hook); everything else is verbatim.
import { useTranslation } from "@bluevoid/i18n"
import { useId } from "react"
import _ from "lodash"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Select"

interface FlagSettingEnumProps {
  onChange?: (value: string) => void
  onToggle?: () => void
  initialValue: string
  options: string[]
  name: string
}

const FlagSettingEnum = (props: FlagSettingEnumProps) => {
  // Recorded cleanup: the legacy file destructured `onToggle` here and
  // never used it (the new app's typecheck rejects unused locals); dropped.
  const { initialValue, onChange, options = [], name } = props
  const t = useTranslation()
  const uuid = useId()
  return (
    <div className="flex grow items-center justify-between gap-2">
      <span className="w-1/2">
        {typeof t[name as keyof typeof t] === "string"
          ? (t[name as keyof typeof t] as string)
          : name}
      </span>
      <Select defaultValue={initialValue} onValueChange={onChange}>
        <SelectTrigger className="w-1/2">
          <SelectValue placeholder={`${t.select} ...`} />
        </SelectTrigger>
        <SelectContent>
          {options.map((val, index) => (
            <SelectItem value={val} key={`${uuid}${index}`}>
              {_.capitalize(
                typeof t[val as keyof typeof t] === "string"
                  ? (t[val as keyof typeof t] as string)
                  : val
              )}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export default FlagSettingEnum
