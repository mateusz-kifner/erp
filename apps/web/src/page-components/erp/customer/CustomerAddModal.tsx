// Ported from the legacy app
// (src/page-components/erp/customer/CustomerAddModal.tsx).
//
// Recorded bug fix (stage B decision): the legacy template picker used
// `entryName="customers"` (plural) — ApiList resolves the router by that
// name (`trpc[entryName].simpleSearch`), and the router is mounted as
// `customer`, so opening the "Szablon" picker crashed in the legacy app.
// Fixed to the singular mount name; the rest is faithful.
import { useEffect, useState } from "react"

import { IconPlus } from "@tabler/icons-react"

import EditableApiEntry from "@/components/editable/EditableApiEntry"
import EditableText from "@/components/editable/EditableText"
import Button from "@/components/ui/Button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog"
import { useTranslation } from "@bluevoid/i18n"
import type { CustomerWithRelations } from "@bluevoid/customer"
import { trpc } from "@/lib/trpc"
import _ from "lodash"
import Editable from "@/components/editable/Editable"

interface CustomerAddModalProps {
  opened: boolean
  onClose: (id?: number) => void
}

const defaultData = { username: "Klient", template: null }

const CustomerAddModal = ({ opened, onClose }: CustomerAddModalProps) => {
  const t = useTranslation()
  const [data, setData] = useState<{
    username: string
    template: Partial<CustomerWithRelations> | null
  }>(defaultData)
  const [error, setError] = useState<string | null>(null)
  const { mutateAsync: createCustomer } = trpc.customer.create.useMutation()

  useEffect(() => {
    if (!opened) {
      setData(defaultData)
      setError(null)
    }
  }, [opened])

  return (
    <Dialog open={opened} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogTitle>Utwórz nowego klienta</DialogTitle>
        {/* TODO PC8: Radix console.warns "Missing Description or
            aria-describedby={undefined}" without one (measured). sr-only
            keeps the look; the string is the modal's own action. */}
        <DialogDescription className="sr-only">
          {t.add} {t.customer.singular}
        </DialogDescription>
        <div className="flex flex-col gap-2">
          <Editable
            data={data}
            onSubmit={(key, val) => {
              setData((prev) => ({ ...prev, [key]: val }))
            }}
          >
            <EditableApiEntry
              label="Szablon"
              keyName="template"
              entryName="customer"
              allowClear
            />
            <EditableText
              label="Nazwa użytkownika"
              keyName="username"
              required
            />
          </Editable>

          <Button
            onClick={() => {
              if (data.username.length === 0)
                return setError("Musisz podać nie pustą nazwę użytkownika")
              const new_customer = {
                ...(data.template ? _.omit(data.template, "id") : {}),
                username: data.username,
                orders: [],
                "orders-archive": [],
              }
              if (data.template?.address) {
                new_customer.address = _.omit(data.template.address, "id")
              }

              createCustomer(new_customer)
                .then((data) => onClose(data.id))
                .catch(() => {
                  setError("Klient o takiej nazwie istnieje.")
                })
            }}
            className="mt-4"
          >
            <IconPlus />
            Utwórz klienta
          </Button>
          <div className="text-red-600">{error}</div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default CustomerAddModal
