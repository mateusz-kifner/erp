import { useEffect, useState } from "react";

import { IconPlus } from "@tabler/icons-react";

import EditableApiEntry from "@/components/editable/EditableApiEntry";
import EditableText from "@/components/editable/EditableText";
import Button from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/Dialog";
import useTranslation from "@/hooks/useTranslation";
import type { OrderWithoutRelations } from "@/server/api/order/validator";
import _ from "lodash";
import Editable from "@/components/editable/Editable";
import api from "@/hooks/api";
import { toast } from "sonner";

interface OrderAddModalProps {
  opened: boolean;
  onClose: (id?: number) => void;
}

const defaultOrder: {
  orderName: string;
  template: Partial<OrderWithoutRelations> | null;
} = { orderName: "Zamówienie", template: null };

const OrderAddModal = ({ opened, onClose }: OrderAddModalProps) => {
  const t = useTranslation();
  const [data, setData] = useState(defaultOrder);
  const [error, setError] = useState<string | null>(null);

  // const { data } = trpc.order.getById.useQuery(template?.id as number, {
  //   enabled: template !== null && template.id !== undefined,
  // });

  const { createOrderAsync } = api.order.useCreate({
    // TODO PC12: same defect as the new tree's copy — a rejected create died
    // in `.catch(console.log)` below, so a failed create (measured: 260-char
    // name -> zod too_big 400) left the modal open with no signal at all.
    // Same silent-fault class as PC7/PC8/PC9/PC11.
    onError: () => {
      toast("Nie udało się utworzyć zamówienia");
    },
  });

  useEffect(() => {
    if (!opened) {
      setData(defaultOrder);
      setError(null);
    }
  }, [opened]);

  return (
    <Dialog open={opened} onOpenChange={() => onClose()}>
      <DialogContent>
        <DialogTitle>Utwórz nowe zamówienie</DialogTitle>
        {/* TODO PC8: Radix console.warns "Missing Description or
            aria-describedby={undefined}" without one (measured). sr-only
            keeps the look; the string is the modal's own action. */}
        <DialogDescription className="sr-only">
          {t.add} {t.order.singular}
        </DialogDescription>
        <Editable
          data={data}
          onSubmit={(key, val) => {
            setData((prev) => ({ ...prev, [key]: val }));
          }}
        >
          <EditableApiEntry
            label="Szablon"
            entryName="order"
            keyName="template"
            allowClear
            listProps={{
              defaultSearch: "Szablon",
              filterKeys: ["name"],
              sortColumn: "name",
              excludeKey: undefined,
            }}
          />
          <EditableText label="Nazwa zamówienia" keyName="orderName" required />

          <Button
            onClick={() => {
              if (data.orderName.length === 0)
                return setError("Musisz podać nie pustą nazwę zamówienia");
              console.log;
              const newOrder = {
                ...(data.template ? _.omit(data.template, "id") : {}),
                name: data.orderName,
              } as OrderWithoutRelations;
              // if (data.template?.address) {
              //   newOrder.address = omit(data.template.address, "id");
              // }
              createOrderAsync(newOrder)
                .then((data) => {
                  onClose(data.id);
                })
                .catch((e) => console.log(e));
            }}
            className="mt-4"
          >
            <IconPlus />
            Utwórz zamówienie
          </Button>
          <div className="text-red-600">{error}</div>
        </Editable>
      </DialogContent>
    </Dialog>
  );
};

export default OrderAddModal;
