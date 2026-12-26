import Button, { buttonVariants } from "@/components/ui/Button";
import { useUserContext } from "@/context/userContext";
import { useIsMobile } from "@/hooks/useIsMobile";
import { cn } from "@/utils/cn";
import { useElementSize } from "@mantine/hooks";
import {
  IconChevronsDown,
  IconChevronsUp,
  IconMenu2,
  IconSettings,
} from "@tabler/icons-react";
import Link from "next/link";
import Notifications from "./Notifications";
import Search from "./Search";
import { useState } from "react";

const Header = () => {
  const { ref, width: actionButtonsWidth } = useElementSize();
  const { setMobileOpen } = useUserContext();
  const isMobile = useIsMobile();

  const [tabsOpen, setTabsOpen] = useState(false);

  return (
    <div className="fixed top-0 left-0 z-40 h-14 w-full">
      <div className="flex h-full w-full items-center justify-between border-stone-800 border-b bg-stone-900 pr-4">
        <div className="flex h-full flex-nowrap items-center justify-between gap-3">
          {isMobile && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setMobileOpen(true);
              }}
              className="rounded-full"
            >
              <IconMenu2 />
            </Button>
          )}
          {/* TODO PC5: same fix as the new app's Header — the 5.5rem box
              matches the desktop rail, but on mobile the rail is hidden and
              the cluster clipped (measured: gearRight 392 > 375 at 375px). */}
          <div className="flex w-14 items-center justify-center md:w-[5.5rem]">
            <Link href="/erp/task" className="cursor-default">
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
          {/* <Messages /> */}
          <Notifications />

          <Link
            href={"/erp/settings"}
            className={cn(
              buttonVariants({ size: "icon", variant: "outline" }),
              "rounded-full border-stone-800 bg-stone-800 hover:bg-stone-700 hover:text-stone-50",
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
              ? "-z-10 -translate-y-full top-16 h-fit w-full rounded border-input bg-background p-2"
              : "ml-20 h-14",
            isMobile && tabsOpen ? "translate-y-0" : "",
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
  );
};

export default Header;
