// Ported from the legacy `src/pages/erp/order/index.tsx` (Next.js page).
//
// Route-level concerns moved out of the page body:
// - `getServerSideProps = createRedirectByRole("employee")` became the
//   `beforeLoad` role gate on the TanStack routes (see routes/erp/order*.tsx
//   and src/server/rbac.ts).
// - The `?id=` query / `/erp/order/:id` path duality became route search
//   validation + a `$id` wrapper route; the page takes `id` as a prop.
// - `router.reload()` after spreadsheet create/delete became invalidation
//   of the order + spreadsheet query routers (the data lives in client-side
//   tRPC queries; a full reload is the legacy's blunt equivalent).
// - The commented-out Design/designBackgrounds/XLSX blocks were dropped —
//   those modules are not ported (the legacy code had them disabled too).
import { useId, useState } from "react"

import Spreadsheet from "@/components/Spreadsheet/Spreadsheet"
import type {
  UniversalCell,
  UniversalMatrix,
} from "@/components/Spreadsheet/useSpreadSheetData"
import verifyMetadata from "@/components/Spreadsheet/verifyMetadata"
import { getColorNameFromHex } from "@/components/editable/EditableColor"
import Workspace from "@/components/layout/Workspace"
import Button from "@/components/ui/Button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu"
import { useTranslation } from "@bluevoid/i18n"
import OrderAddModal from "@/page-components/erp/order/OrderAddModal"
import OrderEditable from "@/page-components/erp/order/OrderEditable"
import OrderList from "@/page-components/erp/order/OrderList"
import OrderMessagesView from "@/page-components/erp/order/OrderMessagesView"
import OrderCustomerView from "@/page-components/erp/order/OrderCustomerView"
import OrderProductionView from "@/page-components/erp/order/OrderProductionView"
import api from "@/hooks/api"
import { trpc } from "@/lib/trpc"
import { useLoaded } from "@/hooks/useLoaded"
import { toast } from "sonner"
import type { Key } from "@/components/editable/Editable"
import NavigationPortal from "@/components/layout/Navigation/NavigationPortal"
import { useAppShortcut } from "@/lib/shortcuts/ShortcutsProvider"
import { useNavigate } from "@tanstack/react-router"
import {
  IconAddressBook,
  IconBuildingFactory2,
  IconCheck,
  IconColorSwatch,
  IconDotsVertical,
  IconMail,
  IconNotebook,
  IconPlus,
  IconRobot,
  IconRuler2,
  IconTable,
  IconTrashX,
} from "@tabler/icons-react"

interface OrdersPageProps {
  id: number | null
}

const OrdersPage = ({ id }: OrdersPageProps) => {
  const uuid = useId()
  const [openAddModal, setOpenAddModal] = useState<boolean>(false)

  // 6.9: Alt+N — this page's create action (the Add modal), the same state
  // the list's + button drives. No-op without the ShortcutsProvider.
  useAppShortcut("new", () => setOpenAddModal(true))

  const navigate = useNavigate()

  const { data: orderData, refetch } = api.order.useGetById(id)
  const { data: productsData } = api.order.useGetRelatedProducts(id)
  const { data: spreadsheetsData } = api.order.useGetRelatedSpreadsheets(id)

  const isLoaded = useLoaded()

  const { mutateAsync: update } = trpc.order.update.useMutation({
    onSuccess: () => {
      refetch().catch((err) => console.log(err))
    },
    // TODO PC13: a rejected update died in `.catch(console.log)` below, so a
    // failed edit (measured: over-cap Notatki -> zod too_big 400 from the
    // Kontakt/Produkcja tabs) vanished on the next reload with no signal.
    // Surface it like the other error toasts in the app.
    onError: () => {
      toast("Nie udało się zapisać zmian")
    },
  })

  const apiUpdate = (key: Key, val: any) => {
    setStatus("loading")
    if (!isLoaded) return
    if (!orderData) return

    update({ id: orderData.id, [key]: val }).catch(console.log)
  }
  // TODO PC13: the create/delete rejections died in `.catch(console.log)`
  // below, so a failed spreadsheet create/delete (delete: the row already
  // gone — stale cache after a delete elsewhere, the PC9/PC11 class) left
  // the user with no signal at all.
  const { mutateAsync: createSpreadsheetMutation } =
    trpc.spreadsheet.create.useMutation({
      onError: () => {
        toast("Nie udało się utworzyć arkusza")
      },
    })

  const { mutateAsync: deleteSpreadsheetMutation } =
    trpc.spreadsheet.deleteById.useMutation({
      onError: () => {
        toast("Nie udało się usunąć arkusza")
      },
    })

  const t = useTranslation()

  const [, setStatus] = useState<"loading" | "idle" | "error" | "success">(
    "idle"
  )

  const childrenMetadata = [
    { label: "Właściwości", icon: IconNotebook },
    { label: "Kontakt", icon: IconAddressBook },
    { label: "Produkcja", icon: IconBuildingFactory2 },
    { label: "E-maile", icon: IconMail },
    ...(spreadsheetsData
      ? spreadsheetsData.map((sheet) => ({
          label: sheet.name ?? `[${t.sheet}]`,
          icon: IconTable,
        }))
      : []),
  ]

  const metadata = productsData
    ? productsData?.reduce((prev: Record<string, { id: number }>, next) => {
        // The legacy `?? "[NAME NOT SET] ..."` right operand was
        // unreachable (a template literal is never nullish) — the key is
        // always `${name}:${id}`, "undefined" and all when name is null.
        // Behavior preserved, dead branch dropped (TS2869).
        prev[`${next.name}:${next.id}`] = {
          id: next.id,
        }
        return prev
      }, {})
    : {}
  const actionFill = (
    table: UniversalMatrix,
    metaId: number
  ): [UniversalMatrix, string, any, any] => {
    if (table[0]?.[0] === undefined) {
      throw new Error(
        "UniversalMatrix is required to contain at least 1 element"
      )
    }
    const row_len = table[0]?.length
    for (const row of table) {
      if (row.length !== row_len) {
        throw new Error(
          "UniversalMatrix is required to have rows of equal length"
        )
      }
    }
    let pusta = true
    table_break: for (let y = 0; y < table.length; y++) {
      for (let x = 0; x < table[0]?.length; x++) {
        if (!(!table[y]?.[x] || (table[y]?.[x] && !table[y]?.[x]?.value))) {
          pusta = false
          break table_break
        }
      }
    }

    if (pusta) {
      const new_table: UniversalMatrix = []
      const product = (productsData?.filter((val) => val.id === metaId) || [
        null,
      ])[0]
      const sizes = product?.sizes ?? []
      const colors = product?.colors ?? []

      for (let y = 0; y < colors.length + 1; y++) {
        new_table.push([])
        for (let x = 0; x < sizes.length + 1; x++) {
          if (y > 0 && x === 0) {
            new_table[y]?.push({
              value: getColorNameFromHex(colors[y - 1] ?? ""),
              metaId,
              metaPropertyId: 0,
            })
          } else if (y === 0 && x > 0) {
            new_table[y]?.push({
              value: sizes[x - 1],
              metaId,
              metaPropertyId: 1,
            })
          } else {
            new_table[y]?.push({ value: "" })
          }
        }
      }

      const title_row = new_table[0]?.map((_val, index) =>
        index === 0 ? ({ value: product?.name } as UniversalCell) : undefined
      )

      if (title_row !== undefined) {
        // @ts-ignore title_row carries undefined cells (see TODO PC13)
        new_table.unshift(title_row)
      }

      return [
        new_table,
        "Auto uzupełnienie się powiodło.",
        undefined,
        undefined,
      ]
    }
    return [
      table,
      "error: Tablica musi być pusta do operacji auto uzupełniania.",
      undefined,
      undefined,
    ]
  }

  // Legacy called `router.reload()` here; the spreadsheets live in
  // client-side tRPC queries, so invalidating the affected routers is the
  // data-equivalent (the order list refetches too, like a reload would).
  // `trpc.useUtils()` is the v11 way — the router record itself has no
  // `invalidate` method.
  const queryUtils = trpc.useUtils()
  const reloadQueries = () => {
    void queryUtils.order.invalidate()
    void queryUtils.spreadsheet.invalidate()
  }

  const addSpreadsheet = () => {
    createSpreadsheetMutation({
      name: `${t.sheet} ${(orderData?.spreadsheets?.length ?? 0) + 1}`,
      data: [
        [{}, {}],
        [{}, {}],
      ],
      orderId: id ?? undefined,
    })
      .then(reloadQueries)
      .catch(console.log)
  }

  const removeSpreadsheet = (id: number) => {
    deleteSpreadsheetMutation(id).then(reloadQueries).catch(console.log)
  }

  return (
    <>
      <NavigationPortal>
        <div className="flex grow flex-col p-4">
          <OrderList
            selectedId={id}
            onAddElement={() => setOpenAddModal(true)}
          />
        </div>
      </NavigationPortal>
      <Workspace
        childrenMetadata={
          id !== null
            ? [
                ...childrenMetadata,
                {
                  label: "",
                  icon: IconPlus,
                  props: {
                    onClick: addSpreadsheet,
                    className: "p-2",
                    onContextMenu: () => {},
                    onMiddleClick: () => {},
                  },
                },
              ]
            : []
        }
        onChange={() => {
          void refetch()
        }}
      >
        {id !== null && (
          <div className="relative flex flex-col gap-4 p-4">
            <OrderEditable id={id} key={`${uuid}order:${id}`} />
          </div>
        )}

        <OrderCustomerView
          orderData={orderData}
          orderApiUpdate={apiUpdate}
          refetch={() => {
            void refetch()
          }}
        />
        <OrderProductionView
          orderData={orderData}
          orderApiUpdate={apiUpdate}
          refetch={() => {
            void refetch()
          }}
        />
        {orderData && (
          <div className="relative p-4">
            <OrderMessagesView orderId={orderData.id} />
          </div>
        )}
        {spreadsheetsData?.map((val, index) => (
          <div key={`${uuid}spreadsheet:${index}:`}>
            <div className="flex justify-between gap-2 p-2 align-middle text-xl">
              <span>{val.name}</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon">
                    <IconDotsVertical />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => removeSpreadsheet(val.id)}>
                    <IconTrashX /> {t.delete}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <Spreadsheet
              id={val.id}
              metadata={metadata}
              metadataVisuals={[
                { icon: IconColorSwatch, label: "Color" },
                { icon: IconRuler2, label: "Size" },
              ]}
              metadataActions={[
                {
                  icon: IconRobot,
                  label: "Auto uzupełnij",
                  action: actionFill,
                },
                {
                  icon: IconCheck,
                  label: "Sprawdź poprawność pól",
                  action: verifyMetadata,
                },
              ]}
            />
          </div>
        ))}
      </Workspace>
      <OrderAddModal
        opened={openAddModal}
        onClose={(newId?: number) => {
          setOpenAddModal(false)
          newId !== undefined && void navigate({ href: `/erp/order/${newId}` })
        }}
      />
    </>
  )
}

export default OrdersPage
