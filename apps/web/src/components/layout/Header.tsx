// Ported from the legacy app (src/components/layout/Header.tsx) — step 2
// Header-chrome stage. The legacy Header carried: the mobile nav toggle,
// the logo link (/erp/task), the workspace tab strip's portal target
// (#HeaderTabs, width computed from the action-button cluster via
// useElementSize), the global-search panel (./Search), the notifications
// bell (./Notifications) and the settings gear (/erp/settings). There was
// NO user menu / sign-out in the legacy Header — sign-out lives on the
// settings page (ported in stage F). The legacy `{/* <Messages /> */}`
// comment (an empty popover stub, never active) was the placeholder for
// the messaging affordance — step 4 stage C replaced it with a Link to
// the live chat (/erp/chat), styled like the settings gear next to it.
//
// Port decisions (recorded):
// - `next/link` becomes TanStack Router's `Link` (`href` → `to`) — the
//   established port pattern.
// - Everything else (classes, structure, the mobile tabs toggle, the
//   computed #HeaderTabs width) is a faithful port; this restores the
//   legacy LayoutERP structure (fixed h-14 bar + `pt-14` main) that
//   stage A had stubbed out with a slim in-main strip.
// - 6.6 addition: a help-circle button (the welcome guide's manual entry)
//   joins the action cluster between the notifications bell and the
//   settings gear — styled like its neighbours. The legacy Header had no
//   help affordance (recorded deviation). DESKTOP-ONLY (`hidden
//   md:inline-flex`, recorded): at 390px the cluster with the fifth button
//   measures 444/390 — the settings gear clips; hidden, it returns to the
//   baseline 392/390 (the gear fits). Mobile re-opens the guide through
//   the Settings entry, which keeps every device covered.
import { useTranslation } from "@bluevoid/i18n"
import Button, { buttonVariants } from "@/components/ui/Button"
import { useWelcomeGuide } from "@/components/welcome/WelcomeGuideProvider"
import { useUserContext } from "@/context/userContext"
import { useIsMobile } from "@/hooks/useIsMobile"
import { cn } from "@/utils/cn"
import { useElementSize } from "@mantine/hooks"
import {
  IconChevronsDown,
  IconChevronsUp,
  IconHelpCircle,
  IconMenu2,
  IconMessageCircle2,
  IconSettings,
} from "@tabler/icons-react"
import { Link } from "@tanstack/react-router"
import { useState } from "react"
import Notifications from "./Notifications"
import Search from "./Search"

const Header = () => {
  const { ref, width: actionButtonsWidth } = useElementSize()
  const { setMobileOpen } = useUserContext()
  const isMobile = useIsMobile()
  // 6.6: the welcome guide's manual entry (the first-run trigger + the
  // Settings button are the other two; the provider no-ops without chrome).
  const { open: openGuide } = useWelcomeGuide()
  const t = useTranslation()

  const [tabsOpen, setTabsOpen] = useState(false)

  return (
    <div className="fixed top-0 left-0 z-40 h-14 w-full">
      <div className="flex h-full w-full items-center justify-between border-b border-stone-800 bg-stone-900 pr-4">
        <div className="flex h-full flex-nowrap items-center justify-between gap-3">
          {isMobile && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setMobileOpen(true)
              }}
              className="rounded-full"
            >
              <IconMenu2 />
            </Button>
          )}
          {/* TODO PC5: the 5.5rem (88px) box matches the desktop nav rail
              width, but on mobile the rail is hidden — the box was dead
              space and the action cluster clipped (measured at 375px:
              gearRight 392 > 375, a 17px clip of the settings gear).
              w-14 saves 32px on mobile only; the desktop #HeaderTabs calc
              below uses 5.5rem only when !isMobile, so it is untouched. */}
          <div className="flex w-14 items-center justify-center md:w-[5.5rem]">
            <Link to="/erp/task" className="cursor-default">
              <img
                src="/assets/logo_micro.png"
                alt="BlueVoid ERP"
                className="h-10"
              />
            </Link>
          </div>
        </div>
        {isMobile && (
          <Button
            className="w-full"
            variant="ghost"
            onClick={() => setTabsOpen((v) => !v)}
          >
            {tabsOpen ? <IconChevronsDown /> : <IconChevronsUp />}
          </Button>
        )}
        <div className="flex justify-end gap-3" ref={ref}>
          <Search />
          <Link
            to={"/erp/chat"}
            className={cn(
              buttonVariants({ size: "icon", variant: "outline" }),
              "rounded-full border-stone-800 bg-stone-800 hover:bg-stone-700 hover:text-stone-50"
            )}
            // TODO PC20: was the hardcoded Polish "Czaty" — under the en
            // locale the link announced itself in Polish (measured:
            // htmlLang "en", aria-label "Czaty"). t.chat.title is the
            // same string under pl ("Czaty") and localized under en
            // ("Chats").
            aria-label={t.chat.title}
          >
            <IconMessageCircle2 className="stroke-gray-200" />
          </Link>
          <Notifications />

          <Button
            variant="outline"
            size="icon"
            onClick={openGuide}
            aria-label={t.welcome.button_label}
            className="hidden rounded-full border-stone-800 bg-stone-800 hover:bg-stone-700 hover:text-stone-50 md:inline-flex"
          >
            <IconHelpCircle className="stroke-gray-200" />
          </Button>

          <Link
            to={"/erp/settings"}
            className={cn(
              buttonVariants({ size: "icon", variant: "outline" }),
              "rounded-full border-stone-800 bg-stone-800 hover:bg-stone-700 hover:text-stone-50"
            )}
          >
            <IconSettings className="stroke-gray-200" />
          </Link>
        </div>
        <div
          id="HeaderTabs"
          className={cn(
            "absolute top-0 left-0 transition-all",
            isMobile
              ? "top-16 -z-10 h-fit w-full -translate-y-full rounded border-input bg-background p-2"
              : "ml-20 h-14",
            isMobile && tabsOpen ? "translate-y-0" : ""
          )}
          style={
            !isMobile
              ? {
                  width: `calc(100% - ${actionButtonsWidth}px - 1rem - 5.5rem)`,
                }
              : undefined
          }
        />
      </div>
    </div>
  )
}

export default Header
