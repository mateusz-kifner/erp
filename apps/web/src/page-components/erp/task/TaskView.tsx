// Ported 1:1 from the legacy app
// (src/page-components/erp/task/TaskView.tsx).
//
// The TASK domain has no router of its own (recorded, stage B): the
// legacy task pages are views over the ORDER domain — this component
// renders the selected order read-only ("task" fields) with an external
// link to the full order page. `useRouter` -> `useNavigate`; types come
// from the ported feature packages (@bluevoid/product, @bluevoid/user).
import Editable, { type Key } from "@/components/editable/Editable"
import EditableAddress from "@/components/editable/EditableAddress"
import EditableApiEntry from "@/components/editable/EditableApiEntry"
import EditableArray from "@/components/editable/EditableArray"
import EditableDate from "@/components/editable/EditableDate"
import EditableDebugInfo from "@/components/editable/EditableDebugInfo"
import EditableEnum from "@/components/editable/EditableEnum"
import EditableFiles from "@/components/editable/EditableFiles"
import EditableRichText from "@/components/editable/EditableRichText"
import EditableShortText from "@/components/editable/EditableShortText"
import EditableSwitch from "@/components/editable/EditableSwitch"
import Button from "@/components/ui/Button"
import Wrapper from "@/components/ui/Wrapper"
import { useLoaded } from "@/hooks/useLoaded"
import type { Product } from "@bluevoid/product"
import type { User } from "@bluevoid/user"
import { trpc } from "@/lib/trpc"
import { truncString } from "@/utils/truncString"
import {
  IconAddressBook,
  IconCash,
  IconExternalLink,
} from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"

interface TaskViewProps {
  id: number | null
}

function TaskView(props: TaskViewProps) {
  const { id } = props
  const isLoaded = useLoaded()
  const navigate = useNavigate()

  const { data, refetch } = trpc.order.getById.useQuery(id as number, {
    enabled: id !== null,
  })
  const { mutateAsync: update } = trpc.order.update.useMutation({
    onSuccess: () => {
      refetch().catch((err) => console.log(err))
    },
    // TODO PC7: a rejected update used to die in `.catch(console.log)`, so
    // a field edit (Notatki over the varchar(255) column cap, say) vanished
    // on the next reload with no signal at all. Surface it like the other
    // error toasts in the app (OrderCustomerView's clipboard toast).
    onError: () => {
      toast("Nie udało się zapisać zmian")
    },
  })

  const apiUpdate = (key: Key, val: any) => {
    if (!isLoaded) return
    if (!data) return

    update({ id: data.id, [key]: val }).catch(console.log)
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
        <Wrapper
          keyName="name" // hint for Editable
          wrapperClassName="flex gap-2 items-center"
          wrapperRightSection={
            <Button
              size="icon"
              variant="ghost"
              className="rounded-full"
              onClick={() => {
                navigate({ href: `/erp/order/${id}` }).catch(console.log)
              }}
            >
              <IconExternalLink />
            </Button>
          }
          disabled
        >
          <EditableShortText
            keyName="name"
            required
            style={{ fontSize: "1.4em" }}
            disabled
          />
        </Wrapper>
        <EditableEnum
          label="Status"
          keyName="status"
          enum_data={[
            "planned",
            "accepted",
            // TODO PC7: the dictionary key is `in_production` (pl/en.json),
            // which is also what the seed and both order views use — the
            // space variant matched nothing, so the option rendered as raw
            // English and saving it wrote a status the rest of the app
            // cannot display or filter on.
            "in_production",
            "wrapped",
            "sent",
            "rejected",
            "archived",
          ]}
        />
        <EditableRichText label="Notatki" keyName="notes" />

        <EditableShortText
          keyName="price"
          label="Cena"
          leftSection={<IconCash />}
          disabled
        />
        <EditableSwitch keyName="isPricePaid" label="Cena zapłacona" disabled />

        <EditableDate
          keyName="dateOfCompletion"
          label="Data ukończenia"
          disabled
        />
        <EditableFiles keyName="files" label="Pliki" disabled />
        <EditableApiEntry
          keyName="customer"
          label="Klient"
          entryName="customer"
          linkEntry
          allowClear
          // listProps={customerListSearchParams}
          disabled
        />

        <EditableAddress
          label="Adres"
          keyName="address"
          leftSection={<IconAddressBook />}
          disabled
        />

        <EditableArray<Product> label="Produkty" keyName="products" disabled>
          <EditableApiEntry
            linkEntry
            entryName="product"
            copyProvider={(value: Product | null) =>
              value?.name ? truncString(value.name, 40) : undefined
            }
            allowClear
          />
        </EditableArray>
        <EditableArray<User> label="Pracownicy" keyName="employees" disabled>
          <EditableApiEntry
            linkEntry
            entryName="user"
            // Recorded adaptation (stage A precedent, OrderEditable): the
            // legacy `username` field does not exist on the Better Auth
            // user shape — the ported pages display `name`.
            copyProvider={(value: { name: string } | null) =>
              value?.name ? truncString(value.name, 40) : undefined
            }
            allowClear
          />
        </EditableArray>
      </Editable>
    </>
  )
}

export default TaskView
