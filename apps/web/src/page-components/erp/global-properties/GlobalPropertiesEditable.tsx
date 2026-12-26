// Ported 1:1 from the legacy app
// (src/page-components/erp/global-properties/GlobalPropertiesEditable.tsx).
// `useRouter` (next/router) -> `useNavigate` (TanStack Router); trpc/i18n
// imports repointed to the new app's modules. The legacy refetch control is
// a plain Button + IconRefresh (NOT the RefetchButton the expense editable
// uses — legacy difference, kept faithful).
import Editable, { type Key } from "@/components/editable/Editable"
import EditableDebugInfo from "@/components/editable/EditableDebugInfo"
import EditableMultiSelect from "@/components/editable/EditableMultiSelect"
import EditableShortText from "@/components/editable/EditableShortText"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/AlertDialog"
import Button from "@/components/ui/Button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu"
import { useLoaded } from "@/hooks/useLoaded"
import { useTranslation } from "@bluevoid/i18n"
import { trpc } from "@/lib/trpc"
import {
  IconDotsVertical,
  IconRefresh,
  IconTrashX,
} from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { toast } from "sonner"

interface GlobalPropertiesEditableProps {
  id: number | null
}

function GlobalPropertiesEditable(props: GlobalPropertiesEditableProps) {
  const { id } = props
  const isLoaded = useLoaded()
  const t = useTranslation()
  const navigate = useNavigate()
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)

  const { data, refetch } = trpc.globalProperty.getById.useQuery(
    id as number,
    {
      enabled: id !== null,
    },
  )
  const { mutateAsync: update } = trpc.globalProperty.update.useMutation({
    onSuccess: () => {
      refetch().catch((err) => console.log(err))
    },
    // TODO PC24: the rejected update died in `.catch(console.log)` below, so a
    // failed edit (measured: rename to an existing name -> 500 unique violation,
    // no toast, the value reverted on reload) vanished with no signal. Surface
    // it like the sibling error toasts (ProductEditable/ExpenseEditable/
    // CustomerEditable/OrderEditable).
    onError: () => {
      toast("Nie udało się zapisać zmian")
    },
  })
  // TODO PC24: the delete rejection died in `.catch(console.log)` below, so a
  // failed delete (measured: the row already gone -> 500) closed the dialog with
  // no signal and left the user on the deleted row's detail. Same silent-fault
  // class as the product/customer/order deletes.
  const { mutateAsync: deleteById } =
    trpc.globalProperty.deleteById.useMutation({
      onError: () => {
        toast("Nie udało się usunąć właściwości")
      },
    })

  const apiUpdate = (key: Key, val: any) => {
    if (!isLoaded) return
    if (!data) return

    update({ id: data.id, [key]: val }).catch(console.log)
  }

  const apiDelete = () => {
    if (!data) return
    deleteById(data.id)
      .then(() => {
        navigate({ href: "/erp/global-properties" }).catch(console.log)
      })
      .catch(console.log)
  }

  if (!data)
    return (
      <div className="-translate-x-1/2 -translate-y-1/2 absolute top-1/2 left-1/2">
        Brak danych
      </div>
    )

  return (
    <>
      <Editable data={data} onSubmit={apiUpdate}>
        <EditableDebugInfo label="ID: " keyName="id" />
        <div className="flex gap-2">
          <Button
            size="icon"
            variant="ghost"
            className="rounded-full"
            onClick={() => {
              refetch().catch(console.log)
            }}
          >
            <IconRefresh />
          </Button>

          <EditableShortText
            keyName="name"
            required
            style={{ fontSize: "1.4em" }}
          />

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon"
                variant="ghost"
                className="direction-reverse rounded-full"
              >
                <IconDotsVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-22 max-w-md">
              <DropdownMenuItem
                onClick={() => setDeleteModalOpen(true)}
                className="flex gap-2 focus:bg-destructive focus:text-destructive-foreground"
              >
                <IconTrashX size={18} /> {t.delete}{" "}
                {t.globalProperty.singular}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <EditableShortText keyName="category" required label="Kategoria" />
        <EditableMultiSelect keyName="data" label="Dane" freeInput />
      </Editable>

      <AlertDialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            {/* TODO PC8: Radix console.errors "requires an AlertDialogTitle"
                when the alert dialog has none (measured on every entity
                page). sr-only keeps the look; the string mirrors this
                page's own delete menu item. */}
            <AlertDialogTitle className="sr-only">
              {t.delete} {t.globalProperty.singular}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t.operation_not_reversible}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={apiDelete} variant="destructive">
              {t.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export default GlobalPropertiesEditable
