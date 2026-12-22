import type { PropsWithChildren } from "react"

import Header from "@/components/layout/Header"
import Navigation from "@/components/layout/Navigation/Navigation"
import { useIsMobile } from "@/hooks/useIsMobile"
import { cn } from "@/utils/cn"

/**
 * The ERP shell — ported from the legacy `src/components/layout/LayoutERP.tsx`.
 *
 * This is now the FAITHFUL legacy structure: `<Navigation />` + the fixed
 * `<Header />` bar + `<main className="pt-14 …">`. Stage A had stubbed the
 * Header out (its Search/Notifications panels awaited the search/session
 * routers) and carried a slim in-main `#HeaderTabs` strip instead. The
 * Header chrome has now landed (step-2 Header-chrome stage: ./Header hosts
 * the global search, the notifications bell, the settings gear and the
 * `#HeaderTabs` portal target with the legacy computed width), so the
 * stopgap strip is removed and the legacy fixed-bar layout is restored —
 * MultiTabsSSR portals the workspace tab strip into the Header's
 * `#HeaderTabs` exactly like legacy.
 */
function LayoutERP({ children }: PropsWithChildren) {
  const isMobile = useIsMobile()

  return (
    <div>
      <Navigation />
      <Header />

      <main
        className={cn(
          "min-h-screen pt-14 transition-all",
          !isMobile && "pl-[5.5rem]"
        )}
      >
        {children}
      </main>
    </div>
  )
}

export default LayoutERP
