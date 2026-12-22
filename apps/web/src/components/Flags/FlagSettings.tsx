// Ported from the legacy app (src/components/Flags/FlagSettings.tsx) —
// stage F (settings group): the settings page renders the three flag
// groups with it.
//
// Recorded adaptation: the legacy version introspected the zod 3 schema
// internals (`extractZodProperties`) to pick the enum/boolean/string
// branch; the new app's flags live as the plain spec in
// `@/components/Flags/flags` (the same recorded decision as the ported
// `useFlag` hook — zod 4 internals differ). The branch is now `spec.kind`;
// names, options, defaults, components and markup are unchanged.
import { type FlagGroups, useFlag } from "@/hooks/useFlag"
import { flagsSpec } from "@/components/Flags/flags"
import { cn } from "@/utils/cn"
import { useId, type ComponentType } from "react"

interface FlagSettingsProps {
  group: FlagGroups
  EnumComponent: ComponentType<{
    name: string
    onChange?: (value: string) => void
    onToggle?: () => void
    initialValue: string
    options: string[]
  }>
  BooleanComponent: ComponentType<{
    name: string
    onChange?: (value: boolean) => void
    onToggle?: () => void
    initialValue: boolean
  }>
  StringComponent: ComponentType<{
    name: string
    onChange: (value: string) => void
    initialValue: string
  }>
  className?: string
}

function FlagSettings(props: FlagSettingsProps) {
  const { group, StringComponent, EnumComponent, BooleanComponent, className } =
    props
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- legacy
  // `useFlag<any>(group)` kept verbatim (the group is dynamic).
  const { flags, set, toggle } = useFlag<any>(group)

  const groupSpec = flagsSpec[group] as Record<string, { kind: string; options?: readonly string[] }>
  const uuid = useId()
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {flags &&
        Object.keys(flags).map((name, index) => {
          const spec = groupSpec[name]
          if (spec?.kind === "enum") {
            return (
              <EnumComponent
                key={`${uuid}${index}`}
                onChange={(value: string) =>
                  set(name as keyof typeof flags, value as any)
                }
                onToggle={() => toggle(name as keyof typeof flags)}
                initialValue={flags[name as keyof typeof flags]}
                options={[...spec.options!]}
                name={name}
              />
            )
          }
          if (spec?.kind === "boolean") {
            return (
              <BooleanComponent
                key={`${uuid}${index}`}
                onChange={(value: boolean) =>
                  set(name as keyof typeof flags, value as any)
                }
                onToggle={() => toggle(name as keyof typeof flags)}
                initialValue={flags[name as keyof typeof flags]}
                name={name}
              />
            )
          }
          if (spec?.kind === "string") {
            return (
              <StringComponent
                key={`${uuid}${index}`}
                onChange={(value: string) =>
                  set(name as keyof typeof flags, value as any)
                }
                initialValue={flags[name as keyof typeof flags]}
                name={name}
              />
            )
          }

          return (
            <div>
              {"[NOT Implemented]"} {name} {spec?.kind}
            </div>
          )
        })}
    </div>
  )
}

export default FlagSettings
