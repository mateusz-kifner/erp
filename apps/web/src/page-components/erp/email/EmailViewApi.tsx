// Ported from the legacy app
// (src/page-components/erp/email/EmailViewApi.tsx).
//
// Recorded deviations (stage D):
// - `next/link` -> a plain `<a>`: the href points at the attachment
//   DOWNLOAD API (a file response), where a full navigation is correct
//   and TanStack's typed-Link param encoding would alter nested-mailbox
//   URLs (the legacy href interpolates the raw mailbox — a nested
//   "Archive/Sub" breaks the single-segment $mailbox route in legacy
//   exactly the same way; kept faithful).
// - `next/router` -> `useNavigate` (same destinations).
// - The unused `lodash` import was dropped (the new toolchain's
//   noUnusedLocals rejects it; the legacy used `_` only inside the
//   commented-out ApiList block, kept below).
// - `t.no_data` replaces the hardcoded "Brak danych" (the pl value is
//   the legacy string verbatim; stage A's EmailView keeps its own
//   hardcoded copy — untouched).
// - The corrupted legacy className on the filename div
//   (`"- 180px)] mr-20 max-h-[90px] w-[calc(100% break-all"`) is kept
//   byte-for-byte; the broken utilities are inert.
import ApiList from "@/components/ApiList"
import Button, { buttonVariants } from "@/components/ui/Button"
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/Dialog"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/Tooltip"
import { useTranslation } from "@bluevoid/i18n"
import type { PublicEmailCredential } from "@bluevoid/email"
import { type RouterNames, trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"
import {
  IconArrowLeft,
  IconDownload,
  IconLink,
  IconLoader2,
} from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useId, useState } from "react"
import EmailView from "./EmailView"
import api from "@/hooks/api"
import navigationData from "@/components/layout/Navigation/navigationData"
import { orders } from "@bluevoid/order/schema"

const entryName: RouterNames = "order"
const gradient =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient

const color =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient?.to

const gradientCSS = `linear-gradient(${gradient?.deg ?? 0}deg, ${
  gradient ? `${gradient.to}33` : color
},${gradient ? `${gradient.from}33` : color} )`

const columns = ["name"]
const columnsExpanded = Object.keys(orders).filter((v) => !v.endsWith("ById"))

interface EmailViewApiProps {
  emailConfig: PublicEmailCredential;
  id: number | null;
  mailbox: string;
}

function EmailViewApi(props: EmailViewApiProps) {
  const { id, mailbox, emailConfig } = props
  // const isLoaded = useLoaded();
  const navigate = useNavigate()
  const uuid = useId()
  const { data } = trpc.email.getByUid.useQuery(
    { emailClientId: emailConfig.id, mailbox, emailId: id as number },
    {
      enabled: id !== null,
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    },
  )
  const t = useTranslation()
  const [orderId, setOrderId] = useState<number | null>(null)
  const [open, setOpen] = useState(false)

  const { data: orderData, isSuccess } = api.order.useGetById(orderId)
  const { data: emailsData } = api.order.useGetRelatedEmails(orderId)
  const { data: filesData } = api.order.useGetRelatedFiles(orderId)

  // tRPC v11 renamed the mutation loading flag `isLoading` -> `isPending`
  // (recorded deviation, stage D).
  const { mutateAsync: orderUpdate, isPending: isLoading2 } =
    api.order.useUpdate()

  const { mutateAsync: transferEmail, isPending: isLoading } =
    trpc.email.downloadByUid.useMutation()

  useEffect(() => {
    if (id !== null && isSuccess && orderData) {
      transferEmail({
        emailClientId: emailConfig.id,
        emailId: id,
        mailbox,
      })
        .then((newMail) => {
          const emailsIds = [
            ...(emailsData ?? []).map((v) => v.id),
            newMail.id,
          ]
          const filesIds = [
            ...(filesData ?? []).map((v) => v.id),
            ...newMail.attachments.map((v) => v.id),
          ]

          orderUpdate({ id: orderData.id, emails: emailsIds, files: filesIds })
            .then(() => setOpen(false))
            .catch(console.log)
          setOrderId(null)
        })
        .catch(console.log)
    }
  }, [orderId, isSuccess])

  if (!data)
    return (
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        {t.no_data}
      </div>
    )

  if (data.avIsInfected)
    return (
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        {t.email_contains_viruses}
      </div>
    )

  return (
    <div className="flex flex-col gap-2 p-2">
      <EmailView
        data={{
          subject: data.subject,
          from: data.from?.text,
          to:
            (Array.isArray(data?.to)
              ? data.to
                  .map((v) => v.text)
                  .reduce((p, n, i) => (i === 0 ? n : `${p}, ${n}`))
              : data?.to?.text) ?? "",
          date: data.date,
          messageUid: id ?? null,
          html: data.html ? data.html : "",
          text: data.text,
        }}
        rightSection={
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild className="rounded-full">
              <Button size="icon" variant="ghost">
                <IconLink />
              </Button>
            </DialogTrigger>
            <DialogContent>
              {isLoading ||
                (isLoading2 && (
                  <div className="absolute inset-0 flex flex-col justify-center text-center align-middle backdrop-blur-sm">
                    {isLoading && t.processing_email}
                    {isLoading2 && t.updating_order}
                    <div className="flex w-full justify-center align-middle">
                      <IconLoader2 size={44} className="animate-spin" />
                    </div>
                  </div>
                ))}
              <ApiList
                columns={columns}
                columnsExpanded={columnsExpanded}
                filterKeys={["name"]}
                entryName={"order"}
                selectedColor={gradient ? gradientCSS : undefined}
                onChange={(id: number) => setOrderId(id)}
              />
              {/* <ApiList
                ListItem={OrderListItem}
                entryName={"order"}
                label={_.capitalize(t.order.plural)}
                onChange={(val: OrderWithoutRelations) => {
                  setOrderId(val.id);
                }}
                listItemProps={
                  {
                    // linkTo: (val: { id: number }) => `/erp/${entryName}/${val.id}`,
                  }
                }

                // {...orderListSearchParams}
              /> */}
            </DialogContent>
          </Dialog>
        }
        leftSection={
          <Button
            size="icon"
            variant="ghost"
            className="rounded-full"
            onClick={() => {
              navigate({
                to: "/erp/email/$user/$mailbox",
                params: {
                  user: String(emailConfig.user),
                  mailbox: mailbox ? mailbox.replace("/", "-") : "INBOX",
                },
              }).catch(console.log)
            }}
          >
            <IconArrowLeft />
          </Button>
        }
      />

      <div className="flex flex-col">
        {data.attachments.map((file, index) => (
          <div
            className="relative flex items-center gap-2 overflow-hidden border-gray-400 border-t border-r border-l border-solid first:rounded-t last:rounded-b dark:border-stone-600 last:border-b"
            key={`${uuid}${index}:attachments`}
          >
            <div className="relative h-[100px] w-[100px] min-w-[100px] overflow-hidden child-hover:visible">
              <img
                src={
                  file.preview
                    ? `data:image/jpeg;base64,${file.preview}`
                    : "/assets/unknown_file.svg"
                }
                alt=""
                width={100}
                height={100}
                className="h-[100px] w-[100px] border-gray-400 border-t-0 border-r border-b-0 border-l-0 object-cover dark:border-stone-600"
              />
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="- 180px)] mr-20 max-h-[90px] w-[calc(100% break-all">
                  {file.name}
                </div>
              </TooltipTrigger>
              {!(file?.name && file?.name?.length < 40) && (
                <TooltipContent className="w-80 whitespace-normal break-all dark:whitespace-normal">
                  {file?.name}
                </TooltipContent>
              )}
            </Tooltip>

            <a
              href={`/api/email/${emailConfig.user}/${mailbox}/${id}/download/${file.name}`}
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon" }),
                "-right-12 -translate-y-1/2 absolute top-1/2 h-32 w-32 rounded-full dark:hover:bg-white/10 hover:bg-black/15",
              )}
            >
              <IconDownload size={26} />
              <div style={{ width: "2.4rem" }} />
            </a>
          </div>
        ))}
      </div>
    </div>
  )
}

export default EmailViewApi