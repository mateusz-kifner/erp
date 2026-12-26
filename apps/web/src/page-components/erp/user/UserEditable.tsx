// Ported from the legacy app (src/page-components/erp/user/UserEditable.tsx).
//
// Port decisions (recorded):
//
// - `useSession` (next-auth/react) -> `authClient.useSession()`
//   (better-auth/react) — same `{ data: session | null }` shape with
//   `session.user.role` (the Better Auth additional field), so the
//   manager-cannot-touch-admin guard reads identically.
// - `useRouter` -> `useNavigate` (TanStack Router); `useTranslation`
//   default import -> the named @bluevoid/i18n export; `trpc` comes
//   from @/lib/trpc (the legacy `@/utils/trpc` barrel).
// - BUG FIX (stage F judgment, recorded): the legacy delete menu item
//   read `{t.delete} {t.customer.singular}` — a copy-paste from the
//   customer page that said "Delete customer" on the USER page. Fixed to
//   `t.user.singular` ("Delete employee"); the rest is faithful,
//   including the hardcoded Polish labels (legacy never i18n'd them)
//   and the `id as string` cast (user ids are varchar(255)).
// - The router-side role guards (manager cannot touch admin rows nor
//   assign admin) live in features/user/src/user-router.ts — this UI is
//   the role-promotion tool the auth stage deferred first-manager
//   promotion to (the FIRST manager still needs SQL).
import { useState } from "react"
import { toast } from "sonner"
import { useNavigate } from "@tanstack/react-router"
import { useTranslation } from "@bluevoid/i18n"
import { IconDotsVertical, IconTrashX } from "@tabler/icons-react"

import Editable, { type Key } from "@/components/editable/Editable"
import EditableDateTime from "@/components/editable/EditableDateTime"
import EditableDebugInfo from "@/components/editable/EditableDebugInfo"
import EditableEnum from "@/components/editable/EditableEnum"
import EditableShortText from "@/components/editable/EditableShortText"
import EditableSwitch from "@/components/editable/EditableSwitch"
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
import RefetchButton from "@/components/ui/RefetchButton"
import { useLoaded } from "@/hooks/useLoaded"
import { authClient } from "@/lib/auth-client"
import { trpc } from "@/lib/trpc"

interface UserEditableProps {
  id: string | null
}

function UserEditable(props: UserEditableProps) {
  const { id } = props
  const isLoaded = useLoaded()
  const navigate = useNavigate()
  const t = useTranslation()
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)

  const { data: session } = authClient.useSession()

  const { data, refetch } = trpc.user.getById.useQuery(id as string, {
    enabled: id !== null,
  })

  const { mutateAsync: update } = trpc.user.update.useMutation({
    onSuccess: () => {
      refetch().catch((err) => console.log(err))
    },
    // TODO PC18: the rejected update died in `.catch(console.log)` below, so a
    // failed edit vanished with no signal (measured: clearing Email -> zod
    // z.email 400 on user.update, the field re-shows the old value on reload;
    // a manager picking "admin" in the Rola enum -> 401 role guard). Surface
    // it like the other error toasts in the app (PC15's ProductEditable and
    // the customer/order/expense edits).
    onError: () => {
      toast("Nie udało się zapisać zmian")
    },
  })
  // TODO PC18: the delete rejection died in `.catch(console.log)` below, so a
  // failed delete closed the dialog with no signal (measured: a manager
  // deleting an admin row -> 401 role guard, the delete menu item is NOT
  // disabled on admin rows; a user referenced by orders_to_users -> 500 FK
  // violation). Same silent-fault class as PC9/PC11/PC15's deletes.
  const { mutateAsync: deleteById } = trpc.user.deleteById.useMutation({
    onError: () => {
      toast("Nie udało się usunąć pracownika")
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
        void navigate({ href: "/erp/user" })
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
      <Editable
        data={data}
        onSubmit={apiUpdate}
        disabled={
          session !== null &&
          data.role === "admin" &&
          session.user.role === "manager"
        }
      >
        <EditableDebugInfo label="ID: " keyName="id" />
        <div className="flex items-center gap-2">
          <RefetchButton onClick={() => void refetch()} />
          <EditableShortText
            keyName="name"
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
              <DropdownMenuItem
                onClick={() => setDeleteModalOpen(true)}
                className="flex gap-2 focus:bg-destructive focus:text-destructive-foreground"
              >
                {t.delete} {t.user.singular} <IconTrashX size={18} />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <EditableShortText label="Email" keyName="email" />
        {/* BUG FIX (stage PC19, recorded): emailVerified is a boolean in the
            Better Auth schema (the legacy timestamp column became boolean in
            cb9463e8), but this field still rendered it through EditableDateTime:
            new Date(true) paints the epoch ("01.01.1970 01:00") and the
            value-falsy branch falls back to new Date() ("now"), so verified and
            unverified users both showed a meaningless date instead of their
            verified state. EditableSwitch (disabled) is the app's read-only
            boolean convention (TaskView's isPricePaid) and shows Tak/Nie. */}
        <EditableSwitch
          label="Email zweryfikowano"
          keyName="emailVerified"
          disabled
        />

        <EditableEnum
          label="Rola"
          keyName="role"
          enum_data={["normal", "employee", "manager", "admin"]}
        />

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
              {t.delete} {t.user.singular}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t.operation_not_reversible}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={apiDelete}>
              {t.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export default UserEditable
