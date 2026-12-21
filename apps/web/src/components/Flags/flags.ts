// Flag definitions — ported from the legacy `src/components/Flags/flags.ts`.
//
// Legacy kept the definitions as a zod schema and introspected its zod 3
// internals (`_def.innerType._def.shape()`) in `useFlag` to implement
// enum/boolean toggling. The new app runs zod 4, whose internals differ,
// so the definitions live here as a plain spec — the single source of
// truth for flag names, value kinds, enum options and defaults. Names,
// options and defaults are identical to the legacy schema.

export type FlagSpec =
  | { kind: "enum"; options: readonly string[]; default: string }
  | { kind: "boolean"; default: boolean }

export const flagsSpec = {
  root: {
    editable_address_mode: {
      kind: "enum",
      options: ["popup", "extend", "always_visible"],
      default: "always_visible",
    },
    mobile_override: {
      kind: "enum",
      options: ["auto", "mobile", "desktop"],
      default: "auto",
    },
    zoom_level: {
      kind: "enum",
      options: ["-3", "-2", "-1", "0", "1", "2", "3"],
      default: "0",
    },
  },
  navigation: {
    main_navigation_type: {
      kind: "enum",
      options: ["icons", "list"],
      default: "list",
    },
    main_navigation_hover: { kind: "boolean", default: false },
  },
  calendar: {
    default_click: {
      kind: "enum",
      options: ["order", "task"],
      default: "task",
    },
    default_view_mode: {
      kind: "enum",
      options: ["month", "week"],
      default: "month",
    },
    default_data_source: {
      kind: "enum",
      options: ["all", "user"],
      default: "user",
    },
  },
} as const satisfies Record<string, Record<string, FlagSpec>>

export type Flags = {
  [G in keyof typeof flagsSpec]: {
    [K in keyof (typeof flagsSpec)[G]]: (typeof flagsSpec)[G][K] extends {
      kind: "enum"
      options: readonly (infer O)[]
    }
      ? O
      : (typeof flagsSpec)[G][K] extends { kind: "boolean" }
        ? boolean
        : never
  }
}

/** All flags at their spec defaults (the legacy `flags.parse(undefined)`). */
export function flagsWithDefaults(): Flags {
  const out = {} as Record<string, Record<string, unknown>>
  for (const [group, groupSpec] of Object.entries(flagsSpec)) {
    out[group] = {}
    for (const [name, spec] of Object.entries(groupSpec)) {
      out[group]![name] = spec.default
    }
  }
  return out as Flags
}
