// Ported from the legacy `src/hooks/useFlag.ts`.
//
// The legacy version introspected the zod 3 schema internals to implement
// `toggle`; the new app runs zod 4 (different internals), so toggling reads
// the plain spec in `@/components/Flags/flags` instead. The public API
// (`flags` per group, `set`, `toggle`) and the localStorage key are
// unchanged.
import { useLocalStorage } from "@mantine/hooks"
import { useEffect } from "react"
import { useLoaded } from "./useLoaded"
import {
  flagsSpec,
  flagsWithDefaults,
  type FlagSpec,
  type Flags,
} from "@/components/Flags/flags"

export type FlagGroups = keyof Flags

export function useFlag<T extends FlagGroups = "root">(group: T) {
  const [flagData, setFlagData] = useLocalStorage<Flags | undefined>({
    key: "flags",
    defaultValue: undefined,
  })
  const isLoaded = useLoaded()
  const set = <TKey extends keyof Flags[T]>(
    name: TKey,
    value: Flags[T][TKey]
  ) => {
    if (flagData === undefined) return
    const val = { ...flagData }
    val[group][name] = value
    setFlagData(val) // cannot use (prev)=>{} due to bug in localstorage hook
  }

  const toggle = (name: keyof Flags[T]) => {
    if (flagData === undefined) return

    const spec = (flagsSpec[group] as Record<string, FlagSpec>)[name as string]
    if (spec === undefined)
      throw new Error(`[Flags]: Unknown flag ${String(group)}.${String(name)}`)

    const val = { ...flagData }
    const cell = val[group] as Record<string, unknown>

    if (spec.kind === "boolean") {
      cell[name as string] = !cell[name as string]
      setFlagData(val) // cannot use (prev)=>{} due to bug in localstorage hook
      return
    }

    const options: string[] = [...spec.options]
    if (options.length === 0) throw new Error("[Flags]: Enum has no options")
    const lastVal = cell[name as string] ?? options[options.length - 1]
    const index = options.findIndex((e) => e === lastVal)
    if (index === -1) return undefined

    if (index === options.length - 1) {
      cell[name as string] = options[0]
    }
    if (index < options.length - 1) {
      cell[name as string] = options[index + 1]!
    }
    setFlagData(val) // cannot use (prev)=>{} due to bug in localstorage hook
  }

  useEffect(() => {
    if (isLoaded) {
      // Legacy validated stored data against the flags schema (filling in
      // defaults for missing keys); merging the spec defaults does the same
      // job here without zod internals.
      const defaults = flagsWithDefaults() as unknown as Record<
        string,
        Record<string, unknown>
      >
      const stored = (flagData ?? {}) as unknown as Record<
        string,
        Record<string, unknown>
      >
      const merged: Record<string, Record<string, unknown>> = {}
      for (const g of Object.keys(flagsSpec)) {
        merged[g] = { ...defaults[g], ...stored[g] }
      }
      setFlagData(merged as unknown as Flags)
    }
  }, [isLoaded])

  return {
    flags: flagData?.[group],
    set,
    toggle,
  }
}
