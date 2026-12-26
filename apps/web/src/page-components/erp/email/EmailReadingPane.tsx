// S12 (step 6.4, plan §4.1) — the reading pane: message header (avatar,
// subject, from/to, date, starred flag), the sanitized HTML body (text
// fallback), attachment cards with token-gated download links, and the
// attach-to-order flow kept from the legacy EmailViewApi.
//
// Recorded decisions:
// - `$uid` in the new routes is the DB message id (the list navigates
//   with the row id; `emailMessage.getMessage` takes the DB id) — the
//   legacy IMAP-uid deep links are superseded. The attach-to-order flow
//   still goes through `email.downloadByUid` when the row carries an IMAP
//   uid (same procedure, idempotent), falling back to linking the
//   already-loaded DB row when the IMAP fetch fails or there is no uid
//   (Sent/Drafts rows) — §0: the database is the client's store.
// - Attachments render as icon tiles + filename + size + a download
//   link (the FileListItem `/api/files/<filename>[?token=]download`
//   pattern). NO `<img>` thumbnails: the seeded files carry no bytes on
//   disk, so thumbnails would 404 — the preview pipeline belongs to the
//   IMAP download path, not to S12.
// - `getMessage` types `attachments` as `unknown[]` (service laxness) —
//   cast to a local structural shape here.
// - The legacy overlay bug (`{isLoading || (isLoading2 && …)}` renders
//   nothing while the transfer is pending) is fixed: the overlay shows
//   for EITHER pending stage.
import { useTranslation } from "@bluevoid/i18n"
import type { PublicEmailCredential } from "@bluevoid/email"
import DOMPurify from "dompurify"
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconCornerUpLeft,
  IconCornerUpLeftDouble,
  IconDownload,
  IconFile,
  IconLink,
  IconLoader2,
  IconMail,
  IconMailForward,
  IconMailOpened,
  IconPhoto,
  IconStar,
  IconStarFilled,
} from "@tabler/icons-react"
import { useEffect, useRef, useState } from "react"

import ApiList from "@/components/ApiList"
import {
  Attachment,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
  AttachmentTrigger,
} from "@/components/ui/Attachment"
import { Avatar, AvatarFallback } from "@/components/ui/Avatar"
import Button from "@/components/ui/Button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/Dialog"
import { Skeleton } from "@/components/ui/Skeleton"
import api from "@/hooks/api"
import navigationData from "@/components/layout/Navigation/navigationData"
import { trpc } from "@/lib/trpc"
import { orders } from "@bluevoid/order/schema"

import {
  EMAIL_AVATAR_GRADIENT,
  formatFileSize,
  formatReadingDate,
  senderInitials,
  senderName,
} from "./emailDisplay"
import EmailThreadSection from "./EmailThreadSection"
import { useEmailFlagToggles } from "./useEmailActions"

/** The `files` row shape `getMessage` puts in `attachments` (typed
 * `unknown[]` there — see the header comment). */
interface AttachmentFile {
  id: number
  size: number | null
  filename: string | null
  originalFilename: string | null
  mimetype: string | null
  token: string | null
}

/** Token-gated download link (the FileListItem pattern; bare
 * `?download` switches the API route to attachment headers). */
function attachmentHref(file: AttachmentFile): string {
  const token =
    file.token && file.token.length > 0 ? `?token=${file.token}&` : "?"
  return `/api/files/${file.filename ?? ""}${token}download`
}

// The order picker gradient — the legacy EmailViewApi's exact pattern
// (the separate `color` variable matters: inlining `gradient?.to` into
// the ternary's false branch narrows the base to `never` and TS rejects
// the access).
const entryName = "order"
const gradient =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient
const color =
  navigationData?.[entryName as keyof typeof navigationData]?.gradient?.to
const gradientCSS = `linear-gradient(${gradient?.deg ?? 0}deg, ${
  gradient ? `${gradient.to}33` : color
},${gradient ? `${gradient.from}33` : color} )`
const columns = ["name"]
const columnsExpanded = Object.keys(orders).filter((v) => !v.endsWith("ById"))

interface EmailReadingPaneProps {
  messageId: number | null
  emailConfig: PublicEmailCredential
  mailbox: string
  onBack: () => void
  /** S13 (§4.4): opens the compose overlay prefilled for this message. */
  onReply: (mode: "reply" | "replyAll" | "forward") => void
  /** S14: cross-folder sibling navigation (the thread section; the page
   *  owns the Drafts branch + the mailbox encoding). */
  onSelectMessage: (id: number, mailbox: string | null) => void
}

function EmailReadingPane({
  messageId,
  emailConfig,
  mailbox,
  onBack,
  onReply,
  onSelectMessage,
}: EmailReadingPaneProps) {
  const t = useTranslation()
  // S14: the explicit seen/star toggles (plan §2 row 9: "toggle" — no
  // auto-mark-read on open, recorded decision; setSeen/setStarred are the
  // single-message procedures, the invalidation reconcile rides the hook).
  const flags = useEmailFlagToggles()

  const {
    data: message,
    isLoading,
    isError,
    error,
    refetch,
  } = trpc.emailMessage.getMessage.useQuery(
    { id: messageId as number },
    {
      enabled: messageId !== null,
      retry: false,
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    }
  )

  // Attach-to-order (legacy EmailViewApi flow, kept): pick an order in
  // the dialog, then link the email (+ its attachment files) to it.
  const [orderId, setOrderId] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  const { data: orderData, isSuccess } = api.order.useGetById(orderId)
  const { data: emailsData } = api.order.useGetRelatedEmails(orderId)
  const { data: filesData } = api.order.useGetRelatedFiles(orderId)
  const { mutateAsync: orderUpdate, isPending: isUpdating } =
    api.order.useUpdate()
  const { mutateAsync: transferEmail, isPending: isTransferring } =
    trpc.email.downloadByUid.useMutation()

  // One link run per picked order (the effect's deps change as the
  // related-emails/files queries settle; without the guard the same
  // order could be linked twice). Reset on dialog close / failure.
  const linkRunRef = useRef<number | null>(null)

  useEffect(() => {
    if (
      orderId === null ||
      !isSuccess ||
      !orderData ||
      !emailsData ||
      !filesData ||
      !message
    )
      return
    if (linkRunRef.current === orderId) return
    linkRunRef.current = orderId

    const attachments = (message.attachments ?? []) as AttachmentFile[]
    const run = async () => {
      let emailsIds = emailsData.map((v) => v.id)
      let filesIds = filesData.map((v) => v.id)
      if (message.messageUid !== null && message.messageUid !== undefined) {
        try {
          // Same procedure as legacy: make sure the DB carries the
          // IMAP message (idempotent), then link THE FETCHED row.
          const newMail = await transferEmail({
            emailClientId: emailConfig.id,
            emailId: message.messageUid,
            mailbox: message.mailbox ?? mailbox,
          })
          emailsIds = [...emailsIds, newMail.id]
          filesIds = [
            ...filesIds,
            ...(newMail.attachments ?? []).map((v: { id: number }) => v.id),
          ]
        } catch {
          // Fallback (recorded): link the already-loaded DB row.
          emailsIds = [...emailsIds, message.id]
          filesIds = [...filesIds, ...attachments.map((v) => v.id)]
        }
      } else {
        // Sent/Drafts rows carry no IMAP uid — link directly.
        emailsIds = [...emailsIds, message.id]
        filesIds = [...filesIds, ...attachments.map((v) => v.id)]
      }
      await orderUpdate({
        id: orderData.id,
        emails: emailsIds,
        files: filesIds,
      })
      setOpen(false)
      setOrderId(null)
      linkRunRef.current = null
    }
    run().catch((err) => {
      console.log(err)
      linkRunRef.current = null
    })
  }, [
    orderId,
    isSuccess,
    orderData,
    emailsData,
    filesData,
    message,
    emailConfig.id,
    mailbox,
    transferEmail,
    orderUpdate,
  ])

  const handleOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) {
      setOrderId(null)
      linkRunRef.current = null
    }
  }

  if (messageId === null) return null

  if (isLoading)
    return (
      <div
        className="flex h-full w-full flex-col gap-4 bg-background p-4"
        aria-busy
      >
        <div className="flex items-center gap-3">
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="mt-2 h-3.5 w-1/3" />
          </div>
        </div>
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-5/6" />
        <Skeleton className="h-3 w-4/6" />
      </div>
    )

  if (isError) {
    const notFound =
      (error as { data?: { code?: string } } | null)?.data?.code === "NOT_FOUND"
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-background p-6 text-center">
        <IconAlertTriangle className="h-6 w-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">
          {notFound
            ? t.emailClient.reading.not_found
            : t.emailClient.list.error}
        </p>
        {!notFound && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void refetch()}
          >
            {t.emailClient.list.retry}
          </Button>
        )}
      </div>
    )
  }

  if (!message) return null

  const sanitizedHtml = message.html ? DOMPurify.sanitize(message.html) : ""
  const attachments = (message.attachments ?? []) as AttachmentFile[]

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-background">
      <div className="border-b p-4">
        <div className="flex items-start gap-3">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="shrink-0 md:hidden"
            onClick={onBack}
            aria-label={t.emailClient.reading.back_to_list}
          >
            <IconArrowLeft />
          </Button>
          <Avatar className="h-10 w-10 shrink-0">
            <AvatarFallback
              className="text-sm font-semibold text-white"
              style={{ background: EMAIL_AVATAR_GRADIENT }}
            >
              {senderInitials(message.from)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg leading-snug font-semibold break-words">
              {message.subject || t.emailClient.list.no_subject}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              <span className="font-medium text-foreground">{t.from}:</span>{" "}
              {senderName(message.from)}
            </p>
            {message.to && (
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{t.to}:</span>{" "}
                {message.to}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <span className="text-xs whitespace-nowrap text-muted-foreground">
              {formatReadingDate(message.date)}
            </span>
            <div className="flex items-center gap-1">
              {/* S14: the seen/star toggles (explicit only — no
                  auto-mark-read on open, recorded decision). */}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={
                  message.seen
                    ? t.emailClient.bulk.mark_unread
                    : t.emailClient.bulk.mark_read
                }
                title={
                  message.seen
                    ? t.emailClient.bulk.mark_unread
                    : t.emailClient.bulk.mark_read
                }
                onClick={() => flags.setSeen(message.id, !message.seen)}
              >
                {message.seen ? <IconMail /> : <IconMailOpened />}
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={
                  message.starred
                    ? t.emailClient.bulk.unstar
                    : t.emailClient.bulk.star
                }
                title={
                  message.starred
                    ? t.emailClient.bulk.unstar
                    : t.emailClient.bulk.star
                }
                onClick={() => flags.setStarred(message.id, !message.starred)}
              >
                {message.starred ? (
                  <IconStarFilled className="h-4 w-4 text-amber-400" />
                ) : (
                  <IconStar className="h-4 w-4" />
                )}
              </Button>
              {/* S13 (§4.4): the reply cluster — reply / reply-all /
                  forward open the compose overlay (prefill lives there). */}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t.emailClient.reading.reply}
                title={t.emailClient.reading.reply}
                onClick={() => onReply("reply")}
              >
                <IconCornerUpLeft />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t.emailClient.reading.reply_all}
                title={t.emailClient.reading.reply_all}
                onClick={() => onReply("replyAll")}
              >
                <IconCornerUpLeftDouble />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t.emailClient.reading.forward}
                title={t.emailClient.reading.forward}
                onClick={() => onReply("forward")}
              >
                <IconMailForward />
              </Button>
              <Dialog open={open} onOpenChange={handleOpenChange}>
                <DialogTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={t.emailClient.reading.attach_to_order}
                  >
                    <IconLink />
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogTitle>
                    {t.emailClient.reading.attach_to_order}
                  </DialogTitle>
                  <DialogDescription className="sr-only">
                    {t.emailClient.reading.select_order}
                  </DialogDescription>
                  {(isTransferring || isUpdating) && (
                    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-background/60 backdrop-blur-sm">
                      <p className="text-sm">
                        {isTransferring ? t.processing_email : t.updating_order}
                      </p>
                      <IconLoader2 size={44} className="animate-spin" />
                    </div>
                  )}
                  <ApiList
                    columns={columns}
                    columnsExpanded={columnsExpanded}
                    filterKeys={["name"]}
                    entryName={"order"}
                    selectedColor={gradient ? gradientCSS : undefined}
                    onChange={(id: number) => setOrderId(id)}
                  />
                </DialogContent>
              </Dialog>
            </div>
          </div>
        </div>
      </div>

      {/* S14: the conversation section (collapsible sibling list; the
          component renders nothing for singletons / foreign keys). */}
      {message.threadKey !== null && (
        <EmailThreadSection
          threadKey={message.threadKey}
          currentMessageId={message.id}
          onSelect={onSelectMessage}
        />
      )}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {sanitizedHtml ? (
          <div
            className="plain-html editor w-full text-stone-950 dark:text-stone-200"
            // biome-ignore lint/security/noDangerouslySetInnerHtml: This is sanitized
            dangerouslySetInnerHTML={{ __html: sanitizedHtml }}
          />
        ) : message.text ? (
          <div className="text-sm whitespace-pre-wrap">{message.text}</div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t.emailClient.reading.no_body}
          </p>
        )}

        {attachments.length > 0 && (
          <div className="mt-6">
            <h2 className="mb-2 text-sm font-semibold">
              {t.emailClient.reading.attachments} ({attachments.length})
            </h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {attachments.map((file) => (
                <li key={file.id}>
                  {/* 6.5 B3 (plan C4): the hand-rolled card becomes the
                      Attachment primitive (registry radix-vega — landed
                      in B1), default size (text-sm title matches the old
                      card; media square 36→40px + icon 18→16px —
                      recorded deltas; the muted icon square keeps its
                      bg-muted look). The whole-card download is
                      preserved via AttachmentTrigger asChild wrapping
                      the existing anchor — the trigger's absolute-inset
                      overlay IS the card, so any click downloads; the
                      anchor carries the accessible name (filename +
                      download label) since the overlay has no text of
                      its own (the old IconDownload aria-label moves
                      there; the icon goes decorative). Recorded
                      decision (plan §7.3): no extra AttachmentAction —
                      the card-level anchor is the primary affordance
                      and an action button would nest interactive
                      elements. The heading + grid stay. */}
                  <Attachment state="done" className="w-full">
                    <AttachmentTrigger asChild>
                      <a
                        href={attachmentHref(file)}
                        aria-label={`${
                          file.originalFilename ||
                          file.filename ||
                          t.emailClient.reading.unknown_file
                        } — ${t.emailClient.reading.download}`}
                      />
                    </AttachmentTrigger>
                    <AttachmentMedia>
                      {file.mimetype?.startsWith("image/") ? (
                        <IconPhoto />
                      ) : (
                        <IconFile />
                      )}
                    </AttachmentMedia>
                    <AttachmentContent>
                      <AttachmentTitle>
                        {file.originalFilename ||
                          file.filename ||
                          t.emailClient.reading.unknown_file}
                      </AttachmentTitle>
                      {formatFileSize(file.size) && (
                        <AttachmentDescription>
                          {formatFileSize(file.size)}
                        </AttachmentDescription>
                      )}
                    </AttachmentContent>
                    <IconDownload
                      className="h-4 w-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                  </Attachment>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}

export default EmailReadingPane
