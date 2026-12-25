// Ported from the legacy app (src/components/layout/Search.tsx) — step 2
// Header-chrome stage: the global-search panel that lives in the Header.
//
// Port decisions (recorded):
// - `next/router`'s `useRouter().push` becomes `useNavigate()` (TanStack
//   Router) with the same href string — the established port pattern.
// - next-auth is gone; the search router (`search.all`) is employee-gated
//   server-side, and the Header only renders inside the gated /erp shell.
// - Legacy BUG fixed (recorded): the result rows carried `onChange` on a
//   plain `<div>` — a div never fires `change`, so legacy search results
//   were NOT clickable (the intent, visible in the commented-out
//   CustomerListItem/OrderListItem block legacy kept, was click-to-navigate).
//   Fixed to `onClick` so the panel is functional; navigation targets are
//   the same legacy ones (`/erp/order/:id`, `/erp/customer/:id`).
// - Recorded cleanup: legacy's commented-out CustomerListItem/OrderListItem
//   imports and JSX block are dropped (dead code, same precedent as the
//   legacy Input.tsx port).
// - The empty-query behavior is legacy-faithful: `search.all` with an empty
//   query builds no ilike conditions, so drizzle returns the first
//   `itemsPerPage` rows of each table — opening the dialog shows the 4
//   newest customers and 4 orders until a query is typed.
import Button from "@/components/ui/Button"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/Dialog"
import { Input } from "@/components/ui/Input"
import { useTranslation } from "@bluevoid/i18n"
import { useAppShortcut } from "@/lib/shortcuts/ShortcutsProvider"
import { trpc } from "@/lib/trpc"
import { useDebouncedValue, useHotkeys } from "@mantine/hooks"
import { IconSearch, IconX } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { useId, useState } from "react"

function Search() {
  const uuid = useId()
  const [open, setOpen] = useState<boolean>(false)
  const navigate = useNavigate()
  const t = useTranslation()
  const [query, setQuery] = useState("")
  const [debouncedQuery] = useDebouncedValue(query, 200)
  useHotkeys([
    [
      "ctrl+K",
      () => {
        setOpen((v) => !v)
        return false
      },
      { preventDefault: true },
    ],
  ])
  // 6.9: "/" — the GitHub/Gmail-convention alias for the pre-existing
  // Ctrl+K toggle above (mantine useHotkeys is a different layer, untouched;
  // this one rides the app-wide shortcut layer — typing-guarded, listed in
  // the cheat-sheet dialog beside Ctrl+K).
  useAppShortcut("search", () => setOpen((v) => !v))
  const { data } = trpc.search.all.useQuery(
    {
      query: debouncedQuery,
      itemsPerPage: 4,
    },
    { enabled: open, refetchOnMount: false, refetchOnWindowFocus: false }
  )
  return (
    <Dialog modal={true} open={open} onOpenChange={(open) => setOpen(open)}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="rounded-full border-stone-800 bg-stone-800 hover:bg-stone-700 hover:text-stone-50"
        >
          <IconSearch className="stroke-gray-200" />
        </Button>
      </DialogTrigger>
      <DialogContent disableClose className="top-24 translate-y-0 p-2">
        {/* Step-3 verification pass: Radix warns (and screen readers get an
            unnamed dialog) without a title. sr-only so the panel's look is
            unchanged; the label is the i18n `search` key. */}
        <DialogTitle className="sr-only">{t.search}</DialogTitle>
        <Input
          className="h-12"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          size="icon"
          variant="ghost"
          className="absolute top-5 right-5 h-6 w-6 rounded-full"
          onClick={() => setQuery("")}
        >
          <IconX size={18} />
        </Button>
        <div className="flex flex-col gap-2">
          <span className="pl-4 text-gray-800 italic first-letter:capitalize dark:text-stone-200">
            {t.order.plural}
          </span>
          {data?.[1].map((order, index) => (
            // 6.5 B4 (plan C9): the click-only div becomes a ghost Button
            // — keyboard-accessible (Tab + Enter), full-width with the
            // hover affordance (recorded delta, plan §7.4). No new
            // strings; the navigation + close behavior is unchanged.
            <Button
              key={`order${uuid}${index}`}
              variant="ghost"
              className="w-full justify-start"
              onClick={() => {
                void navigate({ href: `/erp/order/${order?.id}` })
                setOpen(false)
              }}
            >
              {order.name}
            </Button>
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <span className="pl-4 text-gray-800 italic first-letter:capitalize dark:text-stone-200">
            {t.customer.plural}
          </span>
          {data?.[0].map((customer, index) => (
            // 6.5 B4 (plan C9): as the order rows above — the click-only
            // div becomes a keyboard-accessible ghost Button.
            <Button
              key={`customer${uuid}${index}`}
              variant="ghost"
              className="w-full justify-start"
              onClick={() => {
                void navigate({ href: `/erp/customer/${customer?.id}` })
                setOpen(false)
              }}
            >
              {customer.username}
            </Button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default Search
