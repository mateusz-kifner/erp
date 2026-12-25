// S13 (step 6.4, plan §4.4) — the compose overlay: To/subject/body
// (./EmailComposeEditor), attachment chips (POST /api/upload), the
// reply/reply-all/forward/draft prefill, 2s debounced autosave through
// `emailMessage.saveDraft`, the client-side signature append, and send
// through the S6 `email.send` pipeline. Desktop: centered Dialog
// (max-w-4xl); mobile: full-screen Sheet (the §4.4 overlay, not route —
// compose state is transient).
//
// Recorded decisions:
// - Threading: the client NEVER sends raw In-Reply-To/References — it
//   passes `replyToMessageId` (reply/reply-all, only while no draft row
//   exists yet; later saves/updates keep the row's stored chain per the
//   S7 PATCH semantics) or `draftId` (send consumes the draft and
//   inherits its stored threading). Forward carries no reply context
//   (standard semantics — a forward is a new message).
// - Subject prefill strips existing Re:/Fwd: prefixes first
//   (`stripSubjectPrefixes`, the display-safe threading helper) so the
//   localized prefix never doubles.
// - Signature: appended CLIENT-SIDE at the save/send boundary only —
//   the editor never contains it; draft restore strips the exact stored
//   suffix (endsWith) so repeated open/edit cycles never duplicate it.
// - Autosave: `useDebouncedValue` over the SERIALIZED STRING (mantine
//   resets its timer on a new object identity — never debounce the
//   fields object). A new compose with no content creates no row; an
//   existing draft row always re-syncs (even when cleared — an empty
//   draft is legal per S7). Saves serialize through a promise-chain ref
//   so the create-capture (draftIdRef) is race-free.
// - `saveDraft` NOT_FOUND (the draft was consumed server-side, e.g.
//   sent from another tab) closes the overlay instead of retrying —
//   the S7 handoff rule.
// - Attachment chips are view-local: drafts do NOT carry attachment
//   refs (S8 decision 6), so chips are lost when a draft reopens —
//   recorded as a limitation, not a bug.
// - Empty-body check: the editor's HTML is tag-stripped (the same
//   turndown pipeline that builds the text alternative) — tiptap's
//   empty doc is `<p></p>`, not "". The server's html/text refine is a
//   backstop the signature-appended html trivially satisfies, so the
//   meaningful non-empty check lives here.
import { useTranslation } from "@bluevoid/i18n"
import type { PublicEmailCredential } from "@bluevoid/email"
import { stripSubjectPrefixes } from "@bluevoid/email-message/threading"
import { useDebouncedValue } from "@mantine/hooks"
import DOMPurify from "dompurify"
import {
  IconAlertTriangle,
  IconDeviceFloppy,
  IconFile,
  IconLoader2,
  IconPaperclip,
  IconPhoto,
  IconSend,
  IconX,
} from "@tabler/icons-react"
import { Link } from "@tanstack/react-router"
import { useEffect, useRef, useState, type ChangeEvent } from "react"
import TurndownService from "turndown"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/Attachment"
import Button from "@/components/ui/Button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/Dialog"
import { Input } from "@/components/ui/Input"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/Sheet"
import { Skeleton } from "@/components/ui/Skeleton"
import { useIsMobile } from "@/hooks/useIsMobile"
import { trpc } from "@/lib/trpc"

import { formatFileSize, formatReadingDate, senderName } from "./emailDisplay"
import EmailComposeEditor from "./EmailComposeEditor"

/** What opened the overlay (the parent owns the state; see EmailClientPage). */
export type ComposeIntent =
  | { mode: "new" }
  | { mode: "reply" | "replyAll" | "forward" | "draft"; messageId: number }

interface EmailComposeProps {
  intent: ComposeIntent
  emailConfig: PublicEmailCredential
  onClose: () => void
}

interface ComposeFields {
  to: string
  subject: string
  body: string
}

interface AttachmentChip {
  fileId: number
  token: string | null
  name: string
  size: number | null
  mimetype: string | null
}

/** The v1 address shape: plain addresses only (§2 row 32 — display
 *  names/cc/bcc land with the address-table follow-up). Mirrors the
 *  server's `z.email()` per-address boundary. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const MAX_TO_ADDRESSES = 10
const MAX_TO_LENGTH = 255
const MAX_ATTACHMENT_COUNT = 10
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024

const serializeFields = (fields: ComposeFields): string =>
  JSON.stringify(fields)

const EMPTY_FIELDS = serializeFields({ to: "", subject: "", body: "" })

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
}

/**
 * The signature as it enters the saved/sent HTML (the save/send
 * boundary — the editor never contains it). `white-space:pre-line`
 * keeps the credential's line breaks; the content is escaped (it is
 * user data). Empty/absent signature => empty string (no wrapper).
 */
function signatureHtmlOf(signature: string | null | undefined): string {
  if (!signature || signature.trim() === "") return ""
  return `<div style="margin-top:1em;white-space:pre-line">${escapeHtml(signature)}</div>`
}

/** Strip the exact stored signature suffix (draft restore — the S13
 *  duplication guard). The stored html always ENDS with the appended
 *  wrapper, so endsWith is exact; anything else passes through. */
function stripSignatureSuffix(html: string, signatureHtml: string): string {
  if (signatureHtml.length > 0 && html.endsWith(signatureHtml)) {
    return html.slice(0, -signatureHtml.length)
  }
  return html
}

/** Recipients as typed: split on commas/semicolons/whitespace (§4.4
 *  v1 plain addresses), empties dropped. */
function parseRecipients(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

/** Addresses out of a stored header column ("Name <a@x>, b@y" / "a@x,
 *  b@y") for the reply/reply-all prefill. Angle-form first; a bare
 *  comma/semicolon list falls back to per-token EMAIL_RE matching. */
function extractAddresses(header: string | null | undefined): string[] {
  if (!header) return []
  const out: string[] = []
  for (const match of header.matchAll(/<([^>]+)>/g)) {
    const address = (match[1] ?? "").trim()
    if (address.length > 0) out.push(address)
  }
  if (out.length > 0) return out
  for (const token of header.split(/[,;]/)) {
    const trimmed = token.trim()
    if (trimmed.length > 0 && EMAIL_RE.test(trimmed)) out.push(trimmed)
  }
  return out
}

/** The stored `to` column (joined ", ") back into the To field. */
function splitToColumn(to: string | null): string {
  return (to ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ")
}

// The EditableRichTextSSR turndown pattern (plan §4.4: "the client also
// computes the plain-text alternative by stripping tags").
const turndownService = new TurndownService()

function htmlToPlainText(html: string): string {
  return unescape(
    turndownService
      .turndown(
        html
          .replace(/h[0-9]>/g, "div>")
          .replace(/<\/*(s|em|strong|a|b|i|mark|del|small|ins|sub|sup)>/g, ""),
      )
      .trim(),
  )
}

/** The reply/forward quote block: a "date sender wrote:" line over the
 *  sanitized original (html when present, otherwise the escaped text
 *  with line breaks). §4.4: "body quote block of the sanitized
 *  original". */
function buildQuoteHtml(
  message: { from: string | null; html: string | null; text: string | null; date: Date | null },
  wroteLabel: string,
): string {
  const dateLabel = message.date ? formatReadingDate(message.date) : ""
  const sender = senderName(message.from)
  const header = [dateLabel, sender].filter(Boolean).join(" ")
  const headerLine = header ? `${header} ${wroteLabel}` : wroteLabel
  const original = message.html
    ? DOMPurify.sanitize(message.html)
    : message.text
      ? escapeHtml(message.text).replace(/\r\n|\r|\n/g, "<br>")
      : ""
  return `<div><br></div><div>${escapeHtml(headerLine)}</div>${
    original ? `<blockquote>${original}</blockquote>` : ""
  }`
}

/** The tRPC error's code (TRPCClientError carries `data.code`). */
function trpcErrorCode(error: unknown): string | undefined {
  return (error as { data?: { code?: string } } | null)?.data?.code
}

/** The autosave's hasContent gate (see the header): any recipient,
 *  any subject text, or any non-empty body (tag-stripped — tiptap's
 *  empty doc is `<p></p>`, not ""). */
function hasContent(snapshot: string): boolean {
  const fields = JSON.parse(snapshot) as ComposeFields
  return (
    fields.to.trim() !== "" ||
    fields.subject.trim() !== "" ||
    htmlToPlainText(fields.body) !== ""
  )
}

function EmailCompose({ intent, emailConfig, onClose }: EmailComposeProps) {
  const t = useTranslation()
  const c = t.emailClient.compose
  const isMobile = useIsMobile()

  const utils = trpc.useUtils()
  const saveDraftMutation = trpc.emailMessage.saveDraft.useMutation()
  const sendMutation = trpc.email.send.useMutation()

  // ── state ──
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading")
  const [reloadCount, setReloadCount] = useState(0)
  const [toRaw, setToRaw] = useState("")
  const [subject, setSubject] = useState("")
  const [bodyHtml, setBodyHtml] = useState("")
  const [attachments, setAttachments] = useState<AttachmentChip[]>([])
  const [uploading, setUploading] = useState(false)
  const [sending, setSending] = useState(false)
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle")
  const [sendError, setSendError] = useState<{
    message: string
    detail?: string
    smtpMissing?: boolean
  } | null>(null)

  // ── refs (async safety: the autosave chain, the close-flush and the
  // send all read the LATEST values, not the render closure's) ──
  const fieldsRef = useRef<ComposeFields>({ to: "", subject: "", body: "" })
  const draftIdRef = useRef<number | null>(null)
  const replyToMessageIdRef = useRef<number | null>(null)
  const sentRef = useRef(false)
  const lastSavedRef = useRef<string>(EMPTY_FIELDS)
  const chainRef = useRef<Promise<void>>(Promise.resolve())
  const pendingSavesRef = useRef(0)
  const saveFailedRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const signature = emailConfig.signature ?? ""
  const signatureHtml = signatureHtmlOf(signature)

  // Apply a prefill snapshot: state + the async-safe refs + the
  // last-saved baseline (a restored/quoted prefill is already in sync
  // with the server — autosave must not fire on untouched content).
  const applyPrefill = (
    fields: ComposeFields,
    draftId: number | null,
    replyToMessageId: number | null,
  ) => {
    fieldsRef.current = fields
    setToRaw(fields.to)
    setSubject(fields.subject)
    setBodyHtml(fields.body)
    draftIdRef.current = draftId
    replyToMessageIdRef.current = replyToMessageId
    lastSavedRef.current = serializeFields(fields)
    setPhase("ready")
  }

  // ── prefill (fetch BEFORE the editor mounts, so initialHtml seeds once) ──
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      if (intent.mode === "new") {
        applyPrefill({ to: "", subject: "", body: "" }, null, null)
        return
      }
      setPhase("loading")
      try {
        const message = await utils.emailMessage.getMessage.fetch({
          id: intent.messageId,
        })
        if (cancelled) return
        if (intent.mode === "draft") {
          // Restore the stored draft; strip the signature suffix so the
          // next save/send appends it exactly once. Chips are NOT
          // restored (drafts carry no attachment refs — S8 decision 6).
          applyPrefill(
            {
              to: splitToColumn(message.to),
              subject: message.subject ?? "",
              body: stripSignatureSuffix(message.html ?? "", signatureHtml),
            },
            message.id,
            null,
          )
          return
        }
        const base = stripSubjectPrefixes(message.subject)
        const quote = buildQuoteHtml(message, c.wrote)
        if (intent.mode === "forward") {
          applyPrefill(
            { to: "", subject: base !== null ? `${c.prefix_forward}${base}` : "", body: quote },
            null,
            null,
          )
          return
        }
        // reply / reply-all (v1 = To-only union, minus the own address).
        const own = String(emailConfig.user ?? "").toLowerCase()
        const seen = new Set<string>()
        const recipients: string[] = []
        const candidates =
          intent.mode === "reply"
            ? extractAddresses(message.from)
            : [...extractAddresses(message.from), ...extractAddresses(message.to)]
        for (const address of candidates) {
          const key = address.toLowerCase()
          if (key === own || seen.has(key)) continue
          seen.add(key)
          recipients.push(address)
        }
        applyPrefill(
          {
            to: recipients.join(", "),
            subject: base !== null ? `${c.prefix_reply}${base}` : "",
            body: quote,
          },
          null,
          message.id,
        )
      } catch {
        if (!cancelled) setPhase("error")
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [intent, reloadCount])

  // ── autosave (2s debounce over the SERIALIZED STRING — see header) ──
  const serialized = serializeFields({ to: toRaw, subject, body: bodyHtml })
  const [debouncedSerialized] = useDebouncedValue(serialized, 2000)

  const queueSave = (snapshot: string) => {
    const fields = JSON.parse(snapshot) as ComposeFields
    pendingSavesRef.current += 1
    setSaveStatus("saving")
    chainRef.current = chainRef.current
      .then(async () => {
        // Read the draft id AT EXECUTION time — the chain serializes, so
        // a create queued before this runs has already captured its id
        // (no duplicate-row race). replyToMessageId goes ONLY on the
        // create; updates keep the row's stored chain (S7 PATCH).
        const draftId = draftIdRef.current
        const row = await saveDraftMutation.mutateAsync({
          ...(draftId !== null ? { id: draftId } : {}),
          credentialId: emailConfig.id,
          to: parseRecipients(fields.to),
          subject: fields.subject,
          html: fields.body + signatureHtml,
          text:
            htmlToPlainText(fields.body) +
            (signature !== "" ? `\n\n${signature}` : ""),
          ...(draftId === null && replyToMessageIdRef.current !== null
            ? { replyToMessageId: replyToMessageIdRef.current }
            : {}),
        })
        draftIdRef.current = row.id
        lastSavedRef.current = snapshot
      })
      .catch((error: unknown) => {
        saveFailedRef.current = true
        // The S7 handoff rule: NOT_FOUND means the draft row is gone
        // server-side (consumed elsewhere) — close, do not retry.
        if (trpcErrorCode(error) === "NOT_FOUND") {
          sentRef.current = true // suppress the close-flush save
          onClose()
        }
      })
      .finally(() => {
        pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1)
        if (pendingSavesRef.current === 0) {
          setSaveStatus(saveFailedRef.current ? "idle" : "saved")
          saveFailedRef.current = false
        }
      })
  }

  useEffect(() => {
    if (phase !== "ready" || sentRef.current) return
    if (debouncedSerialized === lastSavedRef.current) return
    // The hasContent gate: a NEW compose with no content creates no row;
    // an EXISTING draft row always re-syncs (even when cleared).
    if (draftIdRef.current === null && !hasContent(debouncedSerialized)) return
    queueSave(debouncedSerialized)
  }, [debouncedSerialized, phase])

  // ── field handlers (state + the refs mirror together) ──
  const handleToChange = (value: string) => {
    fieldsRef.current.to = value
    setToRaw(value)
  }
  const handleSubjectChange = (value: string) => {
    fieldsRef.current.subject = value
    setSubject(value)
  }
  const handleBodyChange = (html: string) => {
    fieldsRef.current.body = html
    setBodyHtml(html)
  }

  // ── attachments ──
  const handleFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const files = Array.from(input.files ?? [])
    // Reset immediately so re-picking the same file fires change again
    // (the File objects stay valid after the input clears).
    input.value = ""
    if (files.length === 0) return
    // Local accumulator over the caps (count + total bytes) — the loop
    // checks BEFORE each upload so a cap breach uploads nothing more.
    let count = attachments.length
    let bytes = attachments.reduce((sum, chip) => sum + (chip.size ?? 0), 0)
    for (const file of files) {
      if (count >= MAX_ATTACHMENT_COUNT) {
        setSendError({ message: c.errors.attachments_limit })
        break
      }
      if (bytes + file.size > MAX_ATTACHMENT_BYTES) {
        setSendError({ message: c.errors.attachments_size })
        break
      }
      setUploading(true)
      try {
        const formData = new FormData()
        formData.append("files", file)
        const response = await fetch("/api/upload", {
          method: "POST",
          body: formData,
        })
        if (!response.ok) throw new Error("upload failed")
        const payload = (await response.json()) as {
          status?: string
          data?: Array<{
            id?: number
            token?: string | null
            size?: number | null
            originalFilename?: string | null
            mimetype?: string | null
          }>
        }
        // Capture the id into a const BEFORE the closure — property
        // narrowings don't survive into the setAttachments callback.
        const fileId = payload.data?.[0]?.id
        if (payload.status !== "success" || !fileId)
          throw new Error("upload failed")
        const row = payload.data?.[0]
        count += 1
        bytes += file.size
        setAttachments((prev) => [
          ...prev,
          {
            fileId,
            token: row?.token ?? null,
            name: row?.originalFilename ?? file.name,
            size: row?.size ?? file.size,
            mimetype: row?.mimetype ?? null,
          },
        ])
      } catch {
        setSendError({ message: c.errors.upload_failed })
      } finally {
        setUploading(false)
      }
    }
  }

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index))
  }

  // ── save / send / close ──
  const handleSave = () => {
    if (sentRef.current) return
    // Unconditional — an empty draft is legal (S7); the gate above only
    // guards the AUTOSAVE's row creation.
    queueSave(serializeFields(fieldsRef.current))
  }

  const handleSend = async () => {
    if (sending || sentRef.current) return
    const fields = fieldsRef.current
    const addresses = parseRecipients(fields.to)
    // Client validation mirrors the server boundary (validator.ts):
    // plain valid addresses, ≤10 / ≤255 joined, non-empty body.
    if (addresses.length === 0 || addresses.some((a) => !EMAIL_RE.test(a))) {
      setSendError({ message: c.errors.invalid_recipients })
      return
    }
    if (
      addresses.length > MAX_TO_ADDRESSES ||
      addresses.join(", ").length > MAX_TO_LENGTH
    ) {
      setSendError({ message: c.errors.recipients_limit })
      return
    }
    if (htmlToPlainText(fields.body) === "") {
      setSendError({ message: c.errors.empty_body })
      return
    }
    setSendError(null)
    setSending(true)
    try {
      await sendMutation.mutateAsync({
        credentialId: emailConfig.id,
        to: addresses,
        subject: fields.subject.trim(),
        html: fields.body + signatureHtml,
        text:
          htmlToPlainText(fields.body) +
          (signature !== "" ? `\n\n${signature}` : ""),
        // draftId wins when a draft row exists (the server inherits the
        // stored threading); otherwise the reply context rides along on
        // the create; forward carries neither.
        ...(draftIdRef.current !== null
          ? { draftId: draftIdRef.current }
          : replyToMessageIdRef.current !== null
            ? { replyToMessageId: replyToMessageIdRef.current }
            : {}),
        ...(attachments.length > 0
          ? {
              attachments: attachments.map((chip) => ({
                fileId: chip.fileId,
                ...(chip.token ? { token: chip.token } : {}),
              })),
            }
          : {}),
      })
      sentRef.current = true
      // Prefix-matches the list queries AND the Starred fan-out's custom
      // ["emailMessage", ...] key (the S12 list pane).
      void utils.emailMessage.invalidate()
      onClose()
    } catch (error) {
      if (trpcErrorCode(error) === "PRECONDITION_FAILED") {
        // §8 risk 3 — nothing configured: name it AND link to the
        // settings surface where the SMTP fields live.
        setSendError({ message: c.errors.smtp_not_configured, smtpMissing: true })
      } else {
        setSendError({
          message: c.errors.send_failed,
          detail: (error as Error).message,
        })
      }
    } finally {
      setSending(false)
    }
  }

  const handleOpenChange = (open: boolean) => {
    if (open) return
    if (!sentRef.current) {
      // Close-flush: a pending change saves fire-and-forget (the parent
      // invalidates on close, so the list picks the draft up). Same
      // gate as the autosave: no row for an empty untouched new compose.
      const snapshot = serializeFields(fieldsRef.current)
      if (
        snapshot !== lastSavedRef.current &&
        (draftIdRef.current !== null || hasContent(snapshot))
      ) {
        queueSave(snapshot)
      }
    }
    onClose()
  }

  const title =
    intent.mode === "new"
      ? c.title_new
      : intent.mode === "reply"
        ? c.title_reply
        : intent.mode === "replyAll"
          ? c.title_reply_all
          : intent.mode === "forward"
            ? c.title_forward
            : c.title_draft

  // ── the form body (shared by the Dialog and the Sheet) ──
  const form =
    phase === "loading" ? (
      <div className="flex flex-col gap-3 py-2" aria-busy>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-[40vh] w-full" />
      </div>
    ) : phase === "error" ? (
      <div className="flex flex-col items-center gap-2 py-10 text-center">
        <IconAlertTriangle className="h-6 w-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{t.emailClient.list.error}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setReloadCount((count) => count + 1)}
        >
          {t.emailClient.list.retry}
        </Button>
      </div>
    ) : (
      <div className="flex flex-col gap-3">
        {sendError && (
          <div
            role="alert"
            className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
          >
            <p className="font-medium">{sendError.message}</p>
            {sendError.detail && (
              <p className="text-xs opacity-80">{sendError.detail}</p>
            )}
            {sendError.smtpMissing && (
              <Link
                to="/erp/settings/email-credentials"
                className="text-xs underline underline-offset-2"
              >
                {c.errors.open_settings}
              </Link>
            )}
          </div>
        )}

        <Input
          value={toRaw}
          onChange={(event) => handleToChange(event.target.value)}
          placeholder={c.to_placeholder}
          aria-label={c.to_placeholder}
          className="h-9"
          autoComplete="off"
        />
        <Input
          value={subject}
          onChange={(event) => handleSubjectChange(event.target.value)}
          placeholder={c.subject_placeholder}
          aria-label={c.subject_placeholder}
          className="h-9"
          autoComplete="off"
        />

        <div className="rounded-md border">
          <EmailComposeEditor
            initialHtml={bodyHtml}
            onChange={handleBodyChange}
            ariaLabel={c.body_label}
          />
        </div>

        {attachments.length > 0 && (
          <ul className="flex flex-wrap gap-2" aria-label={c.attach}>
            {attachments.map((chip, index) => (
              <li key={`${chip.fileId}-${index}`}>
                {/* 6.5 B3 (plan C3): the hand-rolled chip becomes the
                    Attachment primitive (registry radix-vega — landed in
                    B1): size xs, state done, icon media by mimetype
                    (its xs auto-size-3.5 matches the old h-3.5 icon),
                    title = name (max-w-40 cap kept), description =
                    size, remove via AttachmentAction — its icon-xs
                    ghost default (size-6) replaces the old h-5 w-5
                    button (recorded delta). The ul aria-label + the
                    sr-only file input + the global "Uploading…" line
                    stay: per-file uploading states are a behavior
                    change beyond the sweep's bar (plan C3, recorded as
                    a future option). */}
                <Attachment size="xs" state="done">
                  <AttachmentMedia>
                    {chip.mimetype?.startsWith("image/") ? (
                      <IconPhoto />
                    ) : (
                      <IconFile />
                    )}
                  </AttachmentMedia>
                  <AttachmentContent>
                    <AttachmentTitle className="max-w-40">
                      {chip.name}
                    </AttachmentTitle>
                    {formatFileSize(chip.size) && (
                      <AttachmentDescription>
                        {formatFileSize(chip.size)}
                      </AttachmentDescription>
                    )}
                  </AttachmentContent>
                  <AttachmentActions>
                    <AttachmentAction
                      type="button"
                      aria-label={c.remove_attachment}
                      onClick={() => removeAttachment(index)}
                    >
                      <IconX className="h-3 w-3" />
                    </AttachmentAction>
                  </AttachmentActions>
                </Attachment>
              </li>
            ))}
          </ul>
        )}

        {uploading && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <IconLoader2 className="h-3.5 w-3.5 animate-spin" />
            {c.uploading}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="sr-only"
            aria-hidden
            tabIndex={-1}
            onChange={(event) => void handleFiles(event)}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <IconPaperclip className="h-4 w-4" />
            {c.attach}
          </Button>
          <span
            aria-live="polite"
            className="min-w-16 text-xs text-muted-foreground"
          >
            {saveStatus === "saving"
              ? c.saving
              : saveStatus === "saved"
                ? c.saved
                : ""}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sending || uploading}
              onClick={handleSave}
            >
              <IconDeviceFloppy className="h-4 w-4" />
              {c.save}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={sending || uploading}
              onClick={() => void handleSend()}
            >
              {sending ? (
                <IconLoader2 className="h-4 w-4 animate-spin" />
              ) : (
                <IconSend className="h-4 w-4" />
              )}
              {c.send}
            </Button>
          </div>
        </div>
      </div>
    )

  if (isMobile) {
    return (
      <Sheet open onOpenChange={handleOpenChange}>
        <SheetContent
          side="right"
          className="w-full overflow-y-auto p-4 sm:max-w-none"
        >
          <SheetTitle className="pr-8">{title}</SheetTitle>
          {/* Radix dialog primitive (which Sheet wraps) wants a
              description for screen readers — visually hidden. */}
          <span className="sr-only">{c.autosave_hint}</span>
          {form}
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-4xl">
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="sr-only">
          {c.autosave_hint}
        </DialogDescription>
        {form}
      </DialogContent>
    </Dialog>
  )
}

export default EmailCompose