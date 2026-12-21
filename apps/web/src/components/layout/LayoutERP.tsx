import type { PropsWithChildren } from "react"

import Navigation from "@/components/layout/Navigation/Navigation"
import { useIsMobile } from "@/hooks/useIsMobile"
import { cn } from "@/utils/cn"

/**
 * The ERP shell — ported from the legacy `src/components/layout/LayoutERP.tsx`
 * MINUS the `<Header />`: the legacy header's Search and Notifications panels
 * depend on the not-yet-ported search/session routers and on next-auth, so
 * they land with those domains in a later step 2 stage.
 *
 * The legacy Header also hosted the workspace tab strip's portal target
 * (`#HeaderTabs`) in its top row. Until the Header lands, the slim strip
 * below carries ONLY that portal target: MultiTabsSSR returns null without
 * `#HeaderTabs`, so workspace tabs (the order detail's Właściwości/
 * Kontakt/Produkcja/E-maile views etc.) would never render or switch —
 * found during runtime verification. The strip sits inside `<main>` (below
 * the fixed navigation's padding) rather than reproducing the legacy fixed
 * full-width header bar, which would render as an empty chrome band.
 */
function LayoutERP({ children }: PropsWithChildren) {
  const isMobile = useIsMobile()

  return (
    <div>
      <Navigation />

      <main
        className={cn(
          "min-h-screen transition-all",
          !isMobile && "pl-[5.5rem]"
        )}
      >
        <div
          id="HeaderTabs"
          className={cn(isMobile ? "h-fit w-full p-2" : "ml-4 h-14")}
        />
        {children}
      </main>
    </div>
  )
}

export default LayoutERP
