// Ported 1:1 from the legacy app
// (src/page-components/erp/customer/CustomerEditable.tsx).
// `useRouter` -> `useNavigate` (TanStack Router); types come from the
// ported feature packages (@bluevoid/order, @bluevoid/i18n). The legacy
// `api.customer.*` hooks were already ported in stage A (they back the
// order page's customer view) and are reused as-is.
import Editable from "@/components/editable/Editable"
import EditableAddress from "@/components/editable/EditableAddress"
import EditableApiEntry from "@/components/editable/EditableApiEntry"
import EditableArray from "@/components/editable/EditableArray"
import EditableDateTime from "@/components/editable/EditableDateTime"
import EditableDebugInfo from "@/components/editable/EditableDebugInfo"
import EditableRichText from "@/components/editable/EditableRichText"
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
import { useLoaded } from "@/hooks/useLoaded"
import { useTranslation } from "@bluevoid/i18n"
import type { OrderWithoutRelations } from "@bluevoid/order"
import { truncString } from "@/utils/truncString"
import {
  IconAddressBook,
  IconBuildingFactory,
  IconMail,
  IconNote,
  IconPhone,
  IconUser,
  IconDotsVertical,
  IconTrashX,
} from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import RefetchButton from "@/components/ui/RefetchButton"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "@/components/ui/DropdownMenu"
import { useState } from "react"
import api from "@/hooks/api"
import { toast } from "sonner"

//TODO: Remake Array type

interface CustomerEditableProps {
  id: number | null
}

function CustomerEditable(props: CustomerEditableProps) {
  const { id } = props
  const isLoaded = useLoaded()
  const navigate = useNavigate()
  const t = useTranslation()

  const [deleteModalOpen, setDeleteModalOpen] = useState(false)

  const { data, refetch } = api.customer.useGetById(id)

  const { updateCustomerAsync } = api.customer.useUpdate({
    onSuccess: () => {
      refetch().catch((err) => console.log(err))
    },
    // TODO PC11: a rejected update died in `.catch(console.log)` below, so an
    // over-cap edit (firstname/username/... are varchar(255); measured 400
    // "too_big") vanished on the next reload with no signal. Surface it like
    // the other error toasts in the app (TaskView/ExpenseEditable, PC7/PC8).
    onError: () => {
      toast("Nie udało się zapisać zmian")
    },
  })

  // TODO PC11: the delete rejection died in `.catch(console.log)` below, so a
  // failed delete (the row already gone — stale cache after a delete
  // elsewhere) closed the dialog with no signal and left the user on the
  // detail page for a deleted row. Same silent-fault class as PC9's expense
  // delete.
  const { deleteCustomerAsync } = api.customer.useDelete({
    onError: () => {
      toast("Nie udało się usunąć klienta")
    },
  })

  const apiUpdate = (key: string | number, val: any) => {
    if (!isLoaded) return
    if (!data) return
    updateCustomerAsync({ id: data.id, [key]: val }).catch(console.log)
  }

  const apiDelete = () => {
    if (!data) return
    deleteCustomerAsync(data.id)
      .then(() => {
        navigate({ to: "/erp/customer" }).catch(console.log)
      })
      .catch(console.log)
  }

  if (!data)
    return (
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        Brak danych
      </div>
    )

  return (
    <>
      <Editable data={data} onSubmit={apiUpdate}>
        <EditableDebugInfo label="ID: " keyName="id" />
        <div className="flex items-center gap-2">
          <RefetchButton onClick={() => void refetch()} />
          <EditableShortText
            keyName="username"
            leftSection={data.isTemplate ? "Szablon" : undefined}
            required
            style={{ fontSize: "1.4em" }}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="ghost" className="rounded-full">
                <IconDotsVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-22 max-w-md">
              <DropdownMenuCheckboxItem
                onClick={() => apiUpdate("isTemplate", !data.isTemplate)}
                checked={data.isTemplate ?? false}
              >
                {t.template}
              </DropdownMenuCheckboxItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => setDeleteModalOpen(true)}
                className="focus:text-destructive-foreground flex gap-2 focus:bg-destructive"
              >
                {t.delete} {t.customer.singular} <IconTrashX size={18} />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <EditableShortText
          keyName="firstname"
          label="Imie"
          leftSection={<IconUser />}
        />
        <EditableShortText
          keyName="lastname"
          label="Nazwisko"
          leftSection={<IconUser />}
        />
        <EditableRichText
          keyName="notes"
          label="Notatki"
          leftSection={<IconNote />}
        />
        <EditableShortText
          keyName="email"
          label="Email"
          leftSection={<IconMail />}
        />
        <EditableShortText
          keyName="phoneNumber"
          label="Telefon"
          leftSection={<IconPhone />}
        />
        <EditableShortText
          keyName="companyName"
          label="Nazwa firmy"
          leftSection={<IconBuildingFactory />}
        />
        <EditableAddress
          label="Adres"
          keyName="addressId"
          leftSection={<IconAddressBook />}
        />

        <EditableArray<OrderWithoutRelations>
          label="Zamówienia"
          keyName="orders"
          disabled
        >
          <EditableApiEntry
            linkEntry
            entryName="order"
            // Element={OrderListItem}
            copyProvider={(value: OrderWithoutRelations | null) =>
              value?.name ? truncString(value.name, 40) : undefined
            }
          />
        </EditableArray>
        <EditableArray<OrderWithoutRelations>
          label="Zamówienia archiwizowane"
          keyName="ordersArchive"
          disabled
        >
          <EditableApiEntry
            linkEntry
            entryName="order-archive"
            // Element={OrderListItem}
            copyProvider={(value: OrderWithoutRelations | null) =>
              value?.name ? truncString(value.name, 40) : undefined
            }
          />
        </EditableArray>

        <EditableDateTime
          keyName="createdAt"
          label="Utworzono"
          disabled
          collapse
        />
        <EditableDateTime
          keyName="updatedAt"
          label="Edytowano"
          disabled
          collapse
        />
      </Editable>
      <AlertDialog open={deleteModalOpen} onOpenChange={setDeleteModalOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            {/* TODO PC8: Radix console.errors "requires an AlertDialogTitle"
                when the alert dialog has none (measured on every entity
                page). sr-only keeps the look; the string mirrors this
                page's own delete menu item. */}
            <AlertDialogTitle className="sr-only">
              {t.delete} {t.customer.singular}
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

export default CustomerEditable
