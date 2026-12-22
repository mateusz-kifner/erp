// Ported from the legacy app (src/components/layout/Notifications.tsx) —
// step 2 Header-chrome stage: the notifications bell in the Header.
//
// No-WebSocket confirmation: the legacy panel was NEVER WebSocket-fed — it
// polls `session.me` (the user's linked orders) and derives "active orders"
// (completion date within the next 7 days, status not rejected/archived/
// sent) client-side, with a localStorage `prevActiveOrders` counter that
// plays /notification.ogg when the count rises. Nothing here depends on
// Step 4's WS work; the panel is a faithful, complete port.
//
// Port decisions (recorded):
// - next-auth's `useSession()`/`signIn()` become `authClient.useSession()`
//   (better-auth/react) with the established status mapping (`isPending` +
//   `session?.user`, see SignInRedirectPage) and `signIn()` becomes a
//   navigate to /auth/signin — the same destination the legacy NextAuth
//   config pointed at.
// - `next/router`'s `router.push(...).catch(console.log)` becomes
//   `void navigate({ href })` (TanStack Router) — the established port
//   pattern.
// - Legacy BUG fixed (recorded): the order rows carried `onChange` on a
//   plain `<div>` (a div never fires `change`), so notification rows were
//   not clickable in legacy; fixed to `onClick` navigating to the same
//   `/erp/task/:id` the legacy handler targeted.
// - Recorded cleanup: legacy destructured `{ error, isError }` from the
//   query and never read them — dropped (unused bindings); the query
//   options (`retry: false`) are unchanged.
// - The hardcoded Polish strings ("Powiadomienia", "Brak powiadomień") are
//   legacy-faithful (the legacy file hardcoded them; same precedent as the
//   email/global-properties ports).
import { trpc } from "@/lib/trpc"
import { authClient } from "@/lib/auth-client"
import { useLocalStorage } from "@mantine/hooks"
import { IconBell } from "@tabler/icons-react"
import dayjs from "dayjs"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useId, useState } from "react"

import Button from "@/components/ui/Button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/Popover"
import { useIsMobile } from "@/hooks/useIsMobile"

const Notifications = () => {
  const { data: session, isPending } = authClient.useSession()
  const [open, setOpen] = useState<boolean>()
  const [prevActiveOrders, setPrevActiveOrders] = useLocalStorage<number>({
    key: "prevActiveOrders",
    defaultValue: 0,
  })
  const uuid = useId()
  const todayDate = dayjs().format("YYYY-MM-DD")
  const navigate = useNavigate()
  const { data } = trpc.session.me.useQuery(undefined, {
    retry: false,
  })
  const isMobile = useIsMobile()

  useEffect(() => {
    if (isPending) return
    if (!session?.user) {
      void navigate({ to: "/auth/signin" })
    }
  }, [session, isPending, navigate])

  const activeOrders = data?.orders
    ? data?.orders.filter((val) => {
        const timeLeft = val?.dateOfCompletion
          ? dayjs(val?.dateOfCompletion).diff(todayDate, "day")
          : null
        return (
          !(
            val?.status === "rejected" ||
            val?.status === "archived" ||
            val?.status === "sent"
          ) &&
          timeLeft !== null &&
          timeLeft < 7 &&
          timeLeft > -1
        )
      }).length
    : 0

  useEffect(() => {
    if ((prevActiveOrders ?? 0) < activeOrders) {
      const audio = new Audio("/notification.ogg")
      audio.loop = false
      audio.play().catch(() => {})
    }
    setPrevActiveOrders(activeOrders)
  }, [activeOrders])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          size="icon"
          variant="outline"
          className="rounded-full border-stone-800 bg-stone-800 hover:bg-stone-700 hover:text-stone-50"
        >
          <IconBell className="stroke-gray-200" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="flex w-[calc(100vw-32px)] flex-col gap-2 bg-white md:w-96 dark:bg-stone-950"
        sideOffset={10}
        align={isMobile ? "start" : "end"}
        collisionPadding={{ left: 16, right: 16 }}
      >
        <div className="flex">
          <IconBell size={18} /> Powiadomienia
        </div>

        {activeOrders ? (
          data?.orders
            .sort((a, b) =>
              dayjs(a.dateOfCompletion).diff(dayjs(b.dateOfCompletion))
            )
            .filter((_, index) => index < 10)
            .map((val, index) => {
              const timeLeft = val?.dateOfCompletion
                ? dayjs(val?.dateOfCompletion).diff(todayDate, "day")
                : null
              if (
                !(
                  val?.status === "rejected" ||
                  val?.status === "archived" ||
                  val?.status === "sent"
                ) &&
                timeLeft !== null &&
                timeLeft < 7 &&
                timeLeft > -1
              ) {
                return (
                  <div
                    onClick={() => {
                      void navigate({ href: `/erp/task/${val?.id}` })
                      setOpen(false)
                    }}
                    key={uuid + index}
                  >
                    {val?.name}
                  </div>
                )
              }
              return null
            })
        ) : (
          <div>Brak powiadomień</div>
        )}
      </PopoverContent>
    </Popover>
  )
}

export default Notifications
