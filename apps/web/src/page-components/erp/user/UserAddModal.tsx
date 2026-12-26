// Ported from the legacy app (src/page-components/erp/user/UserAddModal.tsx).
//
// Port decisions (recorded):
//
// - `trpc` comes from @/lib/trpc (the legacy `@/utils/trpc` barrel); the
//   create procedure is the ported user router's managerProcedure
//   (features/user/src/user-router.ts — `name` optional, `email` z.email).
// - BUG FIX (stage F judgment, recorded): the legacy modal's submit
//   button said "Utwórz klienta" and the duplicate-error said "Klient o
//   takiej nazwie istnieje." — copy-paste leftovers from the customer
//   modal on a page that creates EMPLOYEES (the dialog title itself was
//   already correct: "Utwórz nowego pracownika"). Fixed to the employee
//   wording; the rest is faithful, including the hardcoded Polish
//   strings and the `username`-keyed local state (the router field is
//   `name` — the legacy mapping `createUser({ name: data.username, ... })`
//   is kept verbatim).
import { useEffect, useState } from "react"

import { IconPlus } from "@tabler/icons-react"

import Editable from "@/components/editable/Editable"
import EditableText from "@/components/editable/EditableText"
import Button from "@/components/ui/Button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog"
import { useTranslation } from "@bluevoid/i18n"
import { trpc } from "@/lib/trpc"

interface UserAddModalProps {
  opened: boolean
  onClose: (id?: string) => void
}

const defaultData = { username: "", email: "" }

const UserAddModal = ({ opened, onClose }: UserAddModalProps) => {
  const t = useTranslation()
  const [data, setData] = useState<{ username: string; email: string }>(
    defaultData,
  )

  const [error, setError] = useState<string | null>(null)
  const { mutateAsync: createUser } = trpc.user.create.useMutation()

  useEffect(() => {
    if (!opened) {
      setData(defaultData)
      setError(null)
    }
  }, [opened])

  return (
    <Dialog open={opened} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Utwórz nowego pracownika</DialogTitle>
        {/* TODO PC8: Radix console.warns "Missing Description or
            aria-describedby={undefined}" without one (measured). sr-only
            keeps the look; the string is the modal's own action. */}
        <DialogDescription className="sr-only">
          {t.add} {t.user.singular}
        </DialogDescription>
        <Editable
          data={data}
          onSubmit={(key, val) => {
            setData((prev) => ({ ...prev, [key]: val }))
          }}
        >
          <EditableText label="Nazwa użytkownika" keyName="username" required />
          <EditableText label="Email" keyName="email" required />

          <Button
            onClick={() => {
              if (data.username.length === 0)
                return setError("Musisz podać nie pustą nazwę użytkownika")

              createUser({ name: data.username, email: data.email })
                .then((data) => data && onClose(data.id))
                .catch(() => {
                  setError("Pracownik z takim adresem e-mail istnieje.")
                })
            }}
            className="mt-4"
          >
            <IconPlus />
            Utwórz pracownika
          </Button>
          <div className="text-red-600">{error}</div>
        </Editable>
      </DialogContent>
    </Dialog>
  )
}

export default UserAddModal
