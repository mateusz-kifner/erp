// Ported 1:1 from the legacy app
// (src/page-components/erp/expense/ExpenseEditable.tsx).
// `useRouter` -> `useNavigate` (TanStack Router). The legacy file called
// `trpc.expense.*` directly (no api hook module) — kept as-is; the
// restored api.expense hooks exist for barrel parity.
import Editable, { type Key } from "@/components/editable/Editable"
import EditableArray from "@/components/editable/EditableArray"
import EditableDateTime from "@/components/editable/EditableDateTime"
import EditableDebugInfo from "@/components/editable/EditableDebugInfo"
import EditableNumber from "@/components/editable/EditableNumber"
import EditableObject from "@/components/editable/EditableObject"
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
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/DropdownMenu"
import RefetchButton from "@/components/ui/RefetchButton"
import { useLoaded } from "@/hooks/useLoaded"
import { useTranslation } from "@bluevoid/i18n"
import { trpc } from "@/lib/trpc"
import { IconCash, IconDotsVertical, IconTrashX } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"
import { useState } from "react"

interface ExpenseEditableProps {
  id: number | null
}

function ExpenseEditable(props: ExpenseEditableProps) {
  const { id } = props
  const isLoaded = useLoaded()
  const t = useTranslation()
  const navigate = useNavigate()
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)

  const { data, refetch } = trpc.expense.getById.useQuery(id as number, {
    enabled: id !== null,
  })
  const { mutateAsync: update } = trpc.expense.update.useMutation({
    onSuccess: () => {
      refetch().catch((err) => console.log(err))
    },
    // TODO PC8: a rejected update used to die in `.catch(console.log)`, so
    // a failed edit (Cena over the decimal column, say) kept showing the
    // typed value while the next reload reverted it — no signal at all
    // (measured: cost "abc" -> 500, field still "abc", reload -> 300.00).
    // Same fault and same fix as TaskView (TODO PC7).
    onError: () => {
      toast("Nie udało się zapisać zmian")
    },
  })
  // TODO PC9: the delete rejection died in `.catch(console.log)` below, so a
  // failed delete (the row already gone — stale cache after a delete
  // elsewhere, measured: 500 from deleteById) gave no signal at all: the
  // dialog closed and the user stayed on the detail page. Same silent-fault
  // class as the update mutation above, fixed in PC8.
  const { mutateAsync: deleteById } = trpc.expense.deleteById.useMutation({
    onError: () => {
      toast("Nie udało się usunąć wydatek")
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
        navigate({ to: "/erp/expense" }).catch(console.log)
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
            keyName="name"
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
                {/* TODO PC8: was `{t.customer.singular}` — a copy-paste from
                    the customer page that said "Delete customer" on the
                    EXPENSE page (measured: menu read "Usuń klient"). Same
                    fault fixed on the user page (stage F): use the entry's
                    own singular noun. */}
                {t.delete} {t.expense.singular} <IconTrashX size={18} />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <EditableShortText
          keyName="cost"
          label="Cena"
          leftSection={<IconCash />}
        />

        <EditableArray keyName="expenseData" label="Paragon">
          <EditableObject>
            <div className="flex gap-2">
              <EditableShortText keyName="name" className="flex-grow" />
              <EditableNumber
                leftSection={<IconCash />}
                keyName="amount"
                className="w-12"
              />
            </div>
          </EditableObject>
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
              {t.delete} {t.expense.singular}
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

export default ExpenseEditable
