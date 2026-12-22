// Ported 1:1 from the legacy app
// (src/components/Flags/FlagSettingString.tsx) — stage F (settings group).
// The legacy "[ NOT IMPLEMENTED ]" placeholder is kept verbatim (no flag in
// the spec carries a string kind; the component exists for interface
// parity with the legacy FlagSettings).
interface FlagSettingStringProps {
  onChange?: (value: string) => void
  initialValue: string
  name: string
}

const FlagSettingString = (props: FlagSettingStringProps) => {
  // Recorded cleanup: legacy also destructured `onChange` here and never
  // used it (the placeholder renders a fixed string); dropped.
  const { initialValue, name } = props
  return (
    <div>
      {"[ NOT IMPLEMENTED ]"}
      {name} {initialValue}
    </div>
  )
}

export default FlagSettingString
