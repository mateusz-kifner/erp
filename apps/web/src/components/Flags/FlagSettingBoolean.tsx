// Ported from the legacy app (src/components/Flags/FlagSettingBoolean.tsx) —
// stage F (settings group). `useTranslation` comes from @bluevoid/i18n (the
// ported hook); the legacy file also declared an unused `useId()` — dropped
// (the new app's lint rejects unused locals).
import { useTranslation } from "@bluevoid/i18n"
import { Switch } from "@/components/ui/Switch"

interface FlagSettingBooleanProps {
  onChange?: (value: boolean) => void
  onToggle?: () => void
  initialValue: boolean
  name: string
}

const FlagSettingBoolean = (props: FlagSettingBooleanProps) => {
  // Recorded cleanup: the legacy file destructured `onToggle` here and
  // never used it (the new app's typecheck rejects unused locals); dropped.
  const { initialValue, onChange, name } = props
  const t = useTranslation()
  return (
    <div className="flex grow items-center justify-between gap-2">
      <span className="w-1/2">
        {typeof t[name as keyof typeof t] === "string"
          ? (t[name as keyof typeof t] as string)
          : name}
      </span>
      <span className="w-1/2">
        <Switch
          variant={"color"}
          defaultChecked={initialValue}
          onCheckedChange={onChange}
        />
      </span>
    </div>
  )
}

export default FlagSettingBoolean
