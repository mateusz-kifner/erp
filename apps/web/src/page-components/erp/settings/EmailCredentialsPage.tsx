// Ported from the legacy `src/pages/erp/settings/email-credentials.tsx`
// (Next.js page). Route-level extraction — routes/erp/settings/
// email-credentials.tsx is the thin route.
//
// Port decisions (recorded):
//
// - GATING: legacy had NO getServerSideProps gate — faithful (no gate).
//   The underlying tRPC procedures are employeeProcedure, so without a
//   session the list query fails and the page renders the empty list —
//   same graceful failure as legacy.
// - `env.NEXT_PUBLIC_DEMO` -> the `config.demo` prop (getClientConfig
//   server function via the route loader — src/server/config.ts).
// - The credentials table/procedures are the stage-D `settings` mount
//   (features/settings/src/router.ts) — reused as-is.
//
// Step 6.4 stage S15 modernization (docs/step6-email-modernization-plan.md
// §3.4/§5, §7 row S15) — recorded decisions:
//
// - ORDER: read before write — the credentials table leads, the Google
//   section (flag-gated) and the add form follow (legacy was form-first).
// - COLUMNS: the table shows the S1 modernization surface — auth type
//   (password/oauth2 badge), the SMTP host:port (+ a "no TLS" hint when
//   smtp_secure is false — the true case is the expected one, so it stays
//   unlabelled noise) and the signature (truncated, full text in the
//   title). The password column answers the serializer's derived
//   `hasPassword` ("Set"/"Not set") — the secret itself never reaches the
//   browser (§3.5).
// - GOOGLE: the Connect button renders ONLY from
//   `config.googleOAuthEnabled` (§5.1 gate 1 — the callback route and the
//   `email.google.status` procedure carry gates 2 and 3); it is a plain
//   anchor (the S11 start route must handle the request server-side:
//   state cookie + 302). Per-credential oauth2 rows show the S11 status
//   surface (connected + the token expiry — `expiresAt` is the ONE
//   token-table column the procedure reads; TOKEN MATERIAL IS NEVER
//   RENDERED, §3.5/§5.4). The §5.5 operator manual steps live in the
//   section's help disclosure.
// - TOASTS: the S11 callback redirects back with `?google_oauth=<reason>`
//   (route search) — the mapped toast fires once, then the param is
//   stripped (replace). Mutation failures toast instead of the legacy
//   `.catch(console.log)` (the debug dumps are dropped with them — the
//   port kept legacy logging; the modernization cleans it).
// - FORM: HTML5 validation (required host/user/password, numeric ports —
//   the legacy form validated nothing and could submit NaN ports); the
//   secure/smtp_secure checkboxes now DEFAULT CHECKED, matching the DB
//   column defaults and the TLS posture (the legacy UI defaulted to
//   unchecked against a `true` column default — recorded deviation).
//   auth_type is NOT a form field: oauth2 is created only by the Google
//   connect flow (S11 upserts the row), manual adds are password
//   credentials. No standalone edit UI in v1 (the plan lists none —
//   corrections are delete + re-add; the connect flow upserts).
// - DEMO: the create form and the delete action stay hidden in demo mode
//   (legacy gating, faithful); the table renders read-only with a note.
// - A11y: semantic table (th scope=col), labelled controls, the delete
//   button carries an accessible name (the legacy icon button had none).
import { useEffect, useId, useRef, useState } from "react"
import {
  getDictionary,
  parseLocaleFromCookieString,
  useTranslation,
} from "@bluevoid/i18n"
import { IconPlus, IconTrashX } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { toast } from "sonner"

import Button, { buttonVariants } from "@/components/ui/Button"
import { Checkbox } from "@/components/ui/Checkbox"
import { Input } from "@/components/ui/Input"
import { Label } from "@/components/ui/Label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Select"
import { Textarea } from "@/components/ui/Textarea"
import dayjs from "@/lib/dayjs"
import { trpc } from "@/lib/trpc"
import type { ClientConfig } from "@/server/config"
import { cn } from "@/utils/cn"

import { googleOAuthToast } from "./googleOAuthResult"

interface EmailCredentialsPageProps {
  config: ClientConfig
  /**
   * The S11 callback's `?google_oauth=<reason>` (route search) — fires
   * the mapped toast once, then the route strips the param.
   */
  googleOAuthResult?: string
}

/**
 * The oauth2 row's connection state (S11 status surface). Enabled ONLY
 * for oauth2 rows with the flag on — with the wiring off the procedure
 * refuses FORBIDDEN (§5.1 gate 3), and password rows have nothing to
 * report. Renders the derived state + the token expiry; never token
 * material (§3.5 — the procedure selects `expiresAt` alone).
 */
function GoogleConnectionStatus({
  credentialId,
  enabled,
}: {
  credentialId: number
  enabled: boolean
}) {
  const t = useTranslation()
  const status = trpc.email.google.status.useQuery(
    { credentialId },
    { enabled, refetchOnWindowFocus: false }
  )
  if (!enabled) return null
  if (status.isLoading) {
    return (
      <span className="text-xs text-muted-foreground">{t.loading}</span>
    )
  }
  if (!status.data?.connected) {
    return (
      <span className="text-xs text-muted-foreground">
        {t.emailSettings.google.not_connected}
      </span>
    )
  }
  return (
    <span className="text-xs">
      <span className="font-medium">{t.emailSettings.google.connected}</span>
      {status.data.tokenExpiresAt != null && (
        <span className="text-muted-foreground">
          {" · "}
          {t.emailSettings.google.expires}{" "}
          {dayjs(status.data.tokenExpiresAt).fromNow()}
        </span>
      )}
    </span>
  )
}

function EmailCredentialsPage({
  config,
  googleOAuthResult,
}: EmailCredentialsPageProps) {
  const uuid = useId()
  const t = useTranslation()
  const navigate = useNavigate()
  const { data, refetch } = trpc.settings.getAllMailCredentials.useQuery()
  const { mutateAsync: createMailCredentialAsync } =
    trpc.settings.createMailCredential.useMutation()
  const { mutateAsync: deleteMailCredentialAsync } =
    trpc.settings.deleteMailCredential.useMutation()
  const [secure, setSecure] = useState(true)
  const [smtpSecure, setSmtpSecure] = useState(true)
  const [protocol, setProtocol] = useState("imap")

  // The S11 redirect's toast — once per landing (the ref survives the
  // refetch re-renders; the param strip unmounts the trigger anyway).
  const resultHandledRef = useRef(false)
  useEffect(() => {
    if (googleOAuthResult === undefined || resultHandledRef.current) {
      return
    }
    resultHandledRef.current = true
    // LOCALE AT FIRE TIME (the S15 dev-run proved the failure mode):
    // this hydration passive effect runs BEFORE the i18n provider's
    // cookie-sync layout-effect re-render — `t` is still the
    // DEFAULT_LOCALE ("pl") dictionary here even when the persisted
    // cookie says "en" (the one-shot ref then locked the pre-sync
    // message in). The cookie IS the provider's own persistence
    // source (react.tsx syncs FROM it) and is readable synchronously,
    // so resolve the toast dictionary from it — no cookie (first
    // visit) falls back to the provider's dictionary, which is
    // DEFAULT_LOCALE in exactly that case. Deterministic: the cookie
    // is not subject to the hydration interleaving.
    const storedLocale = parseLocaleFromCookieString(document.cookie)
    const dict = storedLocale === null ? t : getDictionary(storedLocale)
    const { variant, message } = googleOAuthToast(googleOAuthResult, dict)
    // Sonner 1.5.0 mechanics (the S15 dev-run proved the failure mode):
    // the <Toaster> seeds its state EMPTY and fills it via v.subscribe —
    // inside ITS OWN effect, which runs AFTER this page's effect in the
    // same hydration commit (the page sits in the layout's Outlet; the
    // Toaster is a later sibling). A synchronous toast() here publishes
    // to ZERO subscribers and the toast is lost — no [data-sonner-toast]
    // ever renders. One macrotask of deferral lands after the Toaster's
    // subscribe effect, so the toast renders.
    window.setTimeout(() => toast[variant](message), 0)
    void navigate({
      to: "/erp/settings/email-credentials",
      search: (prev) => ({ ...prev, google_oauth: undefined }),
      replace: true,
    })
  }, [googleOAuthResult, t, navigate])

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const fields = new FormData(form)
    const text = (name: string) => String(fields.get(name) ?? "").trim()
    const port = Number.parseInt(text("port"), 10) || 993
    const smtpPort = Number.parseInt(text("smtpPort"), 10)
    createMailCredentialAsync({
      host: text("host"),
      port,
      protocol,
      user: text("user"),
      password: String(fields.get("password") ?? ""),
      secure,
      smtpSecure,
      ...(text("smtpHost") !== "" ? { smtpHost: text("smtpHost") } : {}),
      ...(Number.isFinite(smtpPort)
        ? { smtpPort }
        : {}),
      ...(text("signature") !== "" ? { signature: text("signature") } : {}),
    })
      .then(() => {
        form.reset()
        setSecure(true)
        setSmtpSecure(true)
        setProtocol("imap")
        return refetch()
      })
      .catch(() => {
        toast.error(t.emailSettings.toasts.create_failed)
      })
  }

  const credentials = data ?? []

  return (
    <div className="flex w-full flex-row items-start justify-center font-sans dark:text-gray-200">
      <div className="card mx-auto mt-8 w-full max-w-4xl rounded bg-white p-6 shadow-xl dark:bg-stone-800">
        <h1 className="text-xl font-semibold">{t.emailSettings.title}</h1>

        <hr className="my-4 dark:border-stone-600" />

        {/* ── The credentials table (read side) ── */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground dark:border-stone-600">
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t.emailSettings.table.host}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t.emailSettings.table.port}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t.emailSettings.table.user}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t.emailSettings.table.auth}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t.emailSettings.table.smtp}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t.emailSettings.table.signature}
                </th>
                <th scope="col" className="py-2 pr-4 font-medium">
                  {t.emailSettings.table.password}
                </th>
                {!config.demo && (
                  <th scope="col" className="py-2 font-medium">
                    <span className="sr-only">
                      {t.emailSettings.table.actions}
                    </span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {data === undefined ? (
                <tr>
                  <td
                    colSpan={config.demo ? 7 : 8}
                    className="py-4 text-muted-foreground"
                  >
                    {t.loading}
                  </td>
                </tr>
              ) : credentials.length === 0 ? (
                <tr>
                  <td
                    colSpan={config.demo ? 7 : 8}
                    className="py-4 text-muted-foreground"
                  >
                    {t.emailSettings.table.empty}
                  </td>
                </tr>
              ) : (
                credentials.map((credential) => {
                  const isOauth2 = credential.authType === "oauth2"
                  const smtp =
                    credential.smtpHost != null && credential.smtpHost !== ""
                      ? [
                          credential.smtpHost,
                          credential.smtpPort != null
                            ? `:${credential.smtpPort}`
                            : "",
                        ].join("")
                      : "—"
                  return (
                    <tr
                      key={credential.id}
                      className="border-b last:border-b-0 dark:border-stone-700"
                    >
                      <td className="py-2.5 pr-4">{credential.host}</td>
                      <td className="py-2.5 pr-4 tabular-nums">
                        {credential.port}
                      </td>
                      <td className="py-2.5 pr-4">{credential.user}</td>
                      <td className="py-2.5 pr-4">
                        <div className="flex flex-col gap-0.5">
                          <span
                            className={
                              isOauth2
                                ? "font-medium"
                                : "text-muted-foreground"
                            }
                          >
                            {isOauth2
                              ? t.emailSettings.table.auth_oauth2
                              : t.emailSettings.table.auth_password}
                          </span>
                          {isOauth2 && (
                            <GoogleConnectionStatus
                              credentialId={credential.id}
                              enabled={config.googleOAuthEnabled}
                            />
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 pr-4">
                        {smtp}
                        {credential.smtpSecure === false && (
                          <span className="text-xs text-muted-foreground">
                            {" · "}
                            {t.emailSettings.table.smtp_no_tls}
                          </span>
                        )}
                      </td>
                      <td
                        className="max-w-40 truncate py-2.5 pr-4"
                        title={credential.signature ?? undefined}
                      >
                        {credential.signature?.trim() ? (
                          credential.signature
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4">
                        <span
                          className={
                            credential.hasPassword
                              ? undefined
                              : "text-muted-foreground"
                          }
                        >
                          {credential.hasPassword
                            ? t.emailSettings.table.password_set
                            : t.emailSettings.table.password_not_set}
                        </span>
                      </td>
                      {!config.demo && (
                        <td className="py-2.5 text-right">
                          <Button
                            type="button"
                            size="icon"
                            variant="destructive"
                            className="h-8 w-8"
                            aria-label={t.emailSettings.table.delete}
                            onClick={() => {
                              deleteMailCredentialAsync(credential.id)
                                .then(() => refetch())
                                .catch(() => {
                                  toast.error(
                                    t.emailSettings.toasts.delete_failed
                                  )
                                })
                            }}
                          >
                            <IconTrashX />
                          </Button>
                        </td>
                      )}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* ── Google OAuth (§5.1 gate 1: the button exists only with the
            wiring on; the start route + the status procedure carry the
            other two gates) ── */}
        {config.googleOAuthEnabled && (
          <>
            <hr className="my-6 dark:border-stone-600" />
            <section className="flex flex-col gap-3">
              <h2 className="font-medium">
                {t.emailSettings.google.title}
              </h2>
              <div>
                {/* A plain anchor on purpose: the S11 start route must
                    handle the navigation server-side (state cookie +
                    302 to Google) — no client router interception.
                    Styled with the shared buttonVariants so it reads as
                    the app's buttons. NOT <Button asChild>: the ported
                    Button renders its left/right sections as extra
                    children ({!!leftSection && …}{children}{…}), which
                    Radix Slot's React.Children.only rejects — a latent
                    Button bug recorded as an S15 residual (the anchor
                    keeps the fix local to this page). */}
                <a
                  href="/api/email/google/start"
                  className={cn(buttonVariants())}
                >
                  {t.emailSettings.google.connect}
                </a>
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-muted-foreground hover:underline">
                  {t.emailSettings.google.help}
                </summary>
                <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground">
                  <li>{t.emailSettings.google.help_step_1}</li>
                  <li>{t.emailSettings.google.help_step_2}</li>
                  <li>{t.emailSettings.google.help_step_3}</li>
                  <li>{t.emailSettings.google.help_step_4}</li>
                  <li>{t.emailSettings.google.help_step_5}</li>
                  <li>{t.emailSettings.google.help_step_6}</li>
                </ol>
              </details>
            </section>
          </>
        )}

        {/* ── The add form (non-demo; legacy gating kept) ── */}
        {!config.demo ? (
          <>
            <hr className="my-6 dark:border-stone-600" />
            <form
              onSubmit={handleSubmit}
              className="grid grid-cols-1 gap-4 sm:grid-cols-2"
            >
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`${uuid}:host:`}
                  label={t.emailSettings.form.host}
                  required
                />
                <Input
                  id={`${uuid}:host:`}
                  name="host"
                  required
                  autoComplete="off"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${uuid}:port:`} label={t.emailSettings.form.port} />
                <Input
                  id={`${uuid}:port:`}
                  name="port"
                  type="number"
                  min={1}
                  max={65535}
                  defaultValue={993}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`${uuid}:protocol:`}
                  label={t.emailSettings.form.protocol}
                />
                <Select value={protocol} onValueChange={setProtocol}>
                  <SelectTrigger
                    id={`${uuid}:protocol:`}
                    className="w-full"
                  >
                    <SelectValue placeholder={`${t.select} ...`} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="imap">IMAP</SelectItem>
                    <SelectItem value="smtp">SMTP</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`${uuid}:user:`}
                  label={t.emailSettings.form.user}
                  required
                />
                <Input
                  id={`${uuid}:user:`}
                  name="user"
                  required
                  autoComplete="off"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`${uuid}:password:`}
                  label={t.emailSettings.form.password}
                  required
                />
                <Input
                  id={`${uuid}:password:`}
                  name="password"
                  type="password"
                  required
                  autoComplete="new-password"
                />
              </div>
              <div className="flex h-10 items-center gap-2">
                <Checkbox
                  id={`${uuid}:secure:`}
                  defaultChecked
                  onCheckedChange={(checked) => setSecure(checked === true)}
                />
                <Label
                  htmlFor={`${uuid}:secure:`}
                  label={t.emailSettings.form.secure}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`${uuid}:smtpHost:`}
                  label={t.emailSettings.form.smtp_host}
                />
                <Input
                  id={`${uuid}:smtpHost:`}
                  name="smtpHost"
                  autoComplete="off"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label
                  htmlFor={`${uuid}:smtpPort:`}
                  label={t.emailSettings.form.smtp_port}
                />
                <Input
                  id={`${uuid}:smtpPort:`}
                  name="smtpPort"
                  type="number"
                  min={1}
                  max={65535}
                />
              </div>
              <div className="flex h-10 items-center gap-2">
                <Checkbox
                  id={`${uuid}:smtpSecure:`}
                  defaultChecked
                  onCheckedChange={(checked) => setSmtpSecure(checked === true)}
                />
                <Label
                  htmlFor={`${uuid}:smtpSecure:`}
                  label={t.emailSettings.form.smtp_secure}
                />
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <Label
                  htmlFor={`${uuid}:signature:`}
                  label={t.emailSettings.form.signature}
                />
                <Textarea id={`${uuid}:signature:`} name="signature" rows={3} />
                <p className="text-xs text-muted-foreground">
                  {t.emailSettings.form.signature_hint}
                </p>
              </div>
              <div className="sm:col-span-2">
                <Button type="submit">
                  <IconPlus />
                  {t.add}
                </Button>
              </div>
            </form>
          </>
        ) : (
          <p className="mt-6 text-sm text-muted-foreground">
            {t.emailSettings.demo_note}
          </p>
        )}
      </div>
    </div>
  )
}

export default EmailCredentialsPage
