import Editable, { type Key } from "@/components/editable/Editable";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card";
import type { OrderWithoutRelations } from "@/server/api/order/validator";
import { trpc } from "@/utils/trpc";
import EditableDebugInfo from "@/components/editable/EditableDebugInfo";
// import { customerListSearchParams } from "../customer/CustomerList";
import { IconMail, IconPhone, IconUser } from "@tabler/icons-react";
import { Separator } from "@/components/ui/Separator";
import DOMPurify from "dompurify";
import EditableApiEntryId from "@/components/editable/EditableApiEntryId";
import { addressToString } from "@/server/api/address/utils";
import { provinces } from "@/components/editable/EditableAddress";
import EditableEnum from "@/components/editable/EditableEnum";
import { useClipboard } from "@mantine/hooks";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import RefetchButton from "@/components/ui/RefetchButton";
import useTranslation from "@/hooks/useTranslation";
import { useLoaded } from "@/hooks/useLoaded";
import EditableText from "@/components/editable/EditableText";
import { Label } from "@/components/ui/Label";
import api from "@/hooks/api";

interface OrderCustomerViewProps {
  orderApiUpdate: (key: string | number, value: any) => void;
  orderData?: OrderWithoutRelations;
  refetch?: () => void;
}

function OrderCustomerView(props: OrderCustomerViewProps) {
  const { orderData, orderApiUpdate, refetch } = props;

  const customerId = orderData?.customerId ?? null;
  const addressId = orderData?.addressId ?? null;
  const clipboard = useClipboard();
  const t = useTranslation();
  const isLoaded = useLoaded();

  const { data } = api.customer.useGetById(customerId);
  const { data: addressData, refetch: addressRefetch } =
    api.customer.useGetRelatedAddress(customerId);

  // const { data } = trpc.customer.getById.useQuery(customerId as number, {
  //   enabled: customerId !== null,
  // });

  // const { data: addressData, refetch: addressRefetch } =
  //   trpc.address.getById.useQuery(addressId as number, {
  //     enabled: addressId !== null,
  //   });

  // const { mutateAsync: update } = trpc.customer.update.useMutation({
  //   onSuccess: () => {
  //     refetch().catch((err) => console.log(err));
  //   },
  // });

  const { mutateAsync: updateAddress } = trpc.address.update.useMutation({
    onSuccess: () => {
      refetch?.();
      // .catch((err) => console.log(err));
    },
    // TODO PC13: a rejected update died in `.catch(console.log)` below, so a
    // failed address edit (measured: 256-char streetName -> zod too_big 400)
    // vanished on the next reload with no signal. Surface it like the other
    // error toasts in the app (TaskView/ExpenseEditable/CustomerEditable).
    onError: () => {
      toast("Nie udało się zapisać zmian");
    },
  });

  const apiUpdateAddress = (key: Key, val: any) => {
    if (!isLoaded) return;
    if (!addressData) return;

    updateAddress({ id: addressData.id, [key]: val }).catch(console.log);
  };

  const notes = data?.notes ? DOMPurify.sanitize(data.notes) : "";

  if (orderData === undefined) return <div>Loading ...</div>;

  const addressStringCustomer = addressToString(addressData ?? undefined);
  const addressStringOrder = addressToString(
    (orderData as unknown as any)?.address ?? undefined,
  );

  const copy = (val?: string | null) => {
    if (!val) return;
    clipboard.copy(val);
    toast("Skopiowano do schowka", {
      description: val,
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-3">
          <RefetchButton onClick={() => refetch?.()} />
          Klient
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 p-4">
        <Editable data={orderData} onSubmit={orderApiUpdate}>
          <EditableDebugInfo label="ID: " keyName="id" />
          <EditableApiEntryId
            keyName="customerId"
            entryName="customer"
            label="Klient"
            linkEntry
            allowClear
            // listProps={customerListSearchParams}
            // Element={CustomerListItem}
          />
          <EditableEnum
            label="Odbiór"
            keyName="pickupMethod"
            enum_data={["not_set", "shipping", "in_person", "delivery"]}
          />
        </Editable>

        <Card className="flex flex-col gap-3 p-2">
          {data ? (
            <>
              <CardHeader>
                {data?.isTemplate ? (
                  <CardDescription>Szablon</CardDescription>
                ) : null}
                <CardTitle className="flex items-center gap-2">
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() =>
                      copy(
                        (data?.firstname && data.firstname?.length > 0) ||
                          (data?.lastname && data.lastname?.length > 0)
                          ? `${data.firstname ?? ""} ${data.lastname ?? ""}`
                          : undefined,
                      )
                    }
                  >
                    <IconUser />
                  </Button>
                  {data?.firstname ?? ""} {data?.lastname ?? ""}
                </CardTitle>
                {data?.companyName ? (
                  <CardDescription>{data?.companyName}</CardDescription>
                ) : null}
              </CardHeader>

              <CardContent className="flex flex-col gap-2">
                <div className="flex items-stretch gap-4">
                  <div className="flex items-center gap-2">
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => copy(data?.email)}
                    >
                      <IconMail />
                    </Button>
                    {data?.email ?? "⸺"}
                  </div>
                  <Separator orientation="vertical" className="h-9" />
                  <div className="flex items-center gap-2">
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => copy(data?.phoneNumber)}
                    >
                      <IconPhone />
                    </Button>

                    {data?.phoneNumber ?? "⸺"}
                  </div>
                  <Separator orientation="vertical" className="h-9" />
                  <div className="flex items-center gap-2">
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => copy(data?.username)}
                    >
                      <IconUser />
                    </Button>

                    {data?.username ?? "⸺"}
                  </div>
                </div>
                <Separator />

                <div className="flex items-stretch gap-4">
                  <div
                    className={`plain-html editor w-full leading-normal${
                      notes.length === 0 ||
                      notes === "<p></p>" ||
                      notes === "<p></p><p></p>"
                        ? "text-gray-400 dark:text-stone-600"
                        : "text-stone-950 dark:text-stone-200"
                    }`}
                    // biome-ignore lint/security/noDangerouslySetInnerHtml: This is intended and sanitized
                    dangerouslySetInnerHTML={{
                      __html:
                        notes.length === 0 ||
                        notes === "<p></p>" ||
                        notes === "<p></p><p></p>"
                          ? "⸺"
                          : notes,
                    }}
                  />
                </div>
              </CardContent>
            </>
          ) : (
            <div>⸺</div>
          )}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Adres Klienta</CardTitle>
          </CardHeader>
          <CardContent className="whitespace-pre">
            {addressStringCustomer ?? "⸺"}{" "}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Adres z zamówienia</CardTitle>
          </CardHeader>
          <CardContent className="whitespace-pre">
            {addressData !== undefined && (
              <Editable data={addressData} onSubmit={apiUpdateAddress}>
                <EditableText
                  label={t.streetName}
                  keyName="streetName"
                  className="text-stone-800 dark:text-stone-200"
                />
                <div className="flex flex-grow gap-2">
                  <EditableText
                    label={t.streetNumber}
                    keyName="streetNumber"
                    className="text-stone-800 dark:text-stone-200"
                  />
                  <EditableText
                    label={t.apartmentNumber}
                    keyName="apartmentNumber"
                    className="text-stone-800 dark:text-stone-200"
                  />
                </div>
                <EditableText
                  label={t.secondLine}
                  keyName="secondLine"
                  className="text-stone-800 dark:text-stone-200"
                />
                <EditableText
                  label={t.postCode}
                  keyName="postCode"
                  className="text-stone-800 dark:text-stone-200"
                />
                <EditableText
                  label={t.city}
                  keyName="city"
                  className="text-stone-800 dark:text-stone-200"
                />
                <div className="flex flex-grow flex-col">
                  <Label label={t.province} />
                  <EditableEnum keyName="province" enum_data={provinces} />
                </div>
              </Editable>
            )}
          </CardContent>
        </Card>
      </CardContent>
    </Card>
  );
}

export default OrderCustomerView;
