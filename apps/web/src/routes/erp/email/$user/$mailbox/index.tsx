import {
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router"

import { useTranslation } from "@bluevoid/i18n"
import { type Dispatch, type SetStateAction, useId, useState } from "react"
import { ErrorBoundary } from "react-error-boundary"
import { IconMail } from "@tabler/icons-react"

import ErrorPage from "@/components/ErrorPage"
import MultiTabs from "@/components/layout/MultiTabs/MultiTabs"
import { Tab } from "@/components/layout/MultiTabs/Tab"
import { useIsMobile } from "@/hooks/useIsMobile"
import EmailFolderTree from "@/page-components/erp/email/EmailFolderTree"
import EmailList from "@/page-components/erp/email/EmailList"
import EmailSendModal from "@/page-components/erp/email/EmailSendModal"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/email/$user/$mailbox` — ported from the legacy
 * `pages/erp/email/[user]/[mailbox]/index.tsx`: the IMAP-client tab
 * strip + folder tree + message list.
 *
 * Recorded notes (stage D):
 * - Legacy `ErrorPage statusCode={404}` (unknown email client in the
 *   URL): stage D replaced the inline return with `throw notFound()`
 *   believing the root router's notFoundComponent is the 404 surface.
 *   Step 6.7 verification FIX (recorded): a notFound() thrown from the
 *   component RENDER is intercepted first by the /erp layout's
 *   ErrorBoundary (routes/erp.tsx), so the user saw "Application
 *   crashed" — a crash surface for a missing client, worse than legacy.
 *   Restored the legacy inline `return <ErrorPage statusCode={404} />`
 *   (same surface legacy rendered; the root notFoundComponent is
 *   unreachable from this position). The stage-D loading guard stays.
 * - The mailbox segment keeps the legacy dash encoding: the URL carries
 *   `-` where the IMAP path has `/` (the legacy single-occurrence
 *   `replace` quirks are kept byte-for-byte in the components/pages).
 * - The legacy MultiTabsOld component is functionally identical to the
 *   ported `components/layout/MultiTabs` (the two legacy copies differ
 *   only in the `active` prop typing); the ported one is used.
 * - The dead `EmailSendModal` (never opened — see the index route) and
 *   the `refreshCounter` state hack are kept faithful.
 * - The ErrorBoundary fallbacks stay hardcoded English (legacy
 *   crash-diagnostics strings).
 */
export const Route = createFileRoute("/erp/email/$user/$mailbox/")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: EmailMailboxRoute,
})

function EmailMailboxRoute() {
  const { user, mailbox: mailboxParam } = Route.useParams()
  const navigate = useNavigate()
  const uuid = useId()
  const t = useTranslation()
  const mailbox: string = mailboxParam.replace("-", "/")
  const { data: emailClients, isLoading } = trpc.email.getAllConfigs.useQuery(
    undefined,
    {
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    },
  )
  const isMobile = useIsMobile()

  const [refreshCounter] = useState(0) // this is hack
  const [openSendModal, setOpenSendModal] = useState<boolean>(false)

  const emailClientsIMAP = emailClients
    ? emailClients.filter((client) => client.protocol === "imap")
    : []

  const emailConfig = emailClientsIMAP.filter(
    (emailClient) => emailClient.user === user,
  )[0]
  if (isLoading) {
    // Loading guard (stage-D deviation): legacy rendered a transient
    // ErrorPage 404 here — `emailClientsIMAP` is [] while the query is
    // pending — and re-rendered into the content once it resolved. A fatal
    // notFound() instead tears the tree down before the data arrives, so
    // pending renders the same loading interstitial as /erp/email/$user
    // and notFound() stays reserved for a loaded list that genuinely lacks
    // this client.
    return (
      <div className="flex gap-4">
        <span>{t.loading}</span>
      </div>
    )
  }
  if (emailConfig === undefined) return <ErrorPage statusCode={404} />

  const currentIMAPuser =
    emailClientsIMAP.map((val, index) => (val.user === user ? index : null)).filter((v) => v !== null)[0] ?? 0

  const setActive: Dispatch<SetStateAction<number | undefined>> = (value) => {
    const active =
      typeof value === "function" ? value(currentIMAPuser) : value

    active !== undefined &&
      navigate({
        to: "/erp/email/$user/$mailbox",
        params: {
          user: String(emailClientsIMAP[active]?.user),
          mailbox: "INBOX",
        },
      }).catch(console.log)
  }

  return (
    <div
      className={cn(
        "flex flex-grow flex-nowrap items-start gap-4 overflow-hidden p-1 sm:p-4",
        isMobile && "flex-col items-stretch",
      )}
    >
      <MultiTabs
        active={currentIMAPuser}
        setActive={setActive}
        pinned={isMobile ? [0] : []}

        // rightSection={
        //   <Tab
        //     className="p-2"
        //     onClick={() => setOpenSendModal(true)}
        //   >
        //     <IconPencil />
        //   </Tab>
        // }
      >
        {emailClientsIMAP.map((val, index) => (
          <Tab key={`${uuid}${index}`} leftSection={<IconMail />}>
            {val.user}
          </Tab>
        ))}
      </MultiTabs>

      <div className="relative flex flex-col rounded bg-white shadow-lg dark:bg-stone-800">
        <ErrorBoundary
          fallback={
            <h1>
              EmailFolderView encountered irreparable error and crashed, please
              reload page.
            </h1>
          }
        >
          <EmailFolderTree
            emailConfig={emailConfig}
            // (the legacy callback param shadowed the outer `mailbox`;
            // renamed here to keep the lint warning baseline — no
            // behavior change)
            onActive={(activeMailbox) => {
              navigate({
                to: "/erp/email/$user/$mailbox",
                params: {
                  user,
                  mailbox: activeMailbox
                    ? activeMailbox.replace("/", "-")
                    : "INBOX",
                },
              }).catch(console.log)
            }}
          />
        </ErrorBoundary>
      </div>
      <div className="relative flex min-h-[16rem] flex-grow flex-col rounded bg-white shadow-lg dark:bg-stone-800">
        <ErrorBoundary
          fallback={
            <h1>
              EmailList encountered irreparable error and crashed, please reload
              page.
            </h1>
          }
        >
          <EmailList
            key={`${uuid}${refreshCounter}`}
            emailConfig={emailConfig}
            mailbox={mailbox}
            onSelect={(uid) => {
              navigate({
                to: "/erp/email/$user/$mailbox/$uid",
                params: {
                  user,
                  mailbox: mailbox ? mailbox.replace("/", "-") : "INBOX",
                  uid: String(uid),
                },
              }).catch(console.log)
            }}
          />
        </ErrorBoundary>
      </div>
      <EmailSendModal
        opened={openSendModal}
        onClose={() => {
          setOpenSendModal(false)
        }}
      />
    </div>
  )
}