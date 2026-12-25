// 6.5 B1 (plan §6.3) — shadcn registry `radix-vega` variant of `kbd`,
// fetched manually from https://ui.shadcn.com/r/styles/radix-vega/kbd.json
// (Stage A 2026-12-25; re-fetched and verified unchanged at Stage B — NOT
// `npx shadcn add`, plan §6.2: the app's `base-vega` components.json style
// would pull Base UI rewrites + registry deps over the legacy Button).
// Adaptation: `cn` → @/utils/cn (rule 1); React type import made explicit
// (app convention + verbatimModuleSyntax); upstream structure + data-slot
// attributes verbatim (rule 6 — KbdGroup renders a <kbd> upstream; kept).
// Consumer: ShortcutsHelpDialog (C5, batch B4).
import type * as React from "react"

import { cn } from "@/utils/cn"

function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-sm bg-muted px-1 font-sans text-xs font-medium text-muted-foreground select-none in-data-[slot=tooltip-content]:bg-background/20 in-data-[slot=tooltip-content]:text-background dark:in-data-[slot=tooltip-content]:bg-background/10 [&_svg:not([class*='size-'])]:size-3",
        className
      )}
      {...props}
    />
  )
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    />
  )
}

export { Kbd, KbdGroup }