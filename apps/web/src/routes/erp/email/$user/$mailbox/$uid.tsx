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
import EmailSendModal from "@/page-components/erp/email/EmailSendModal"
import EmailViewApi from "@/page-components/erp/email/EmailViewApi"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"
import { getQueryAsIntOrNull } from "@/utils/query"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/email/$user/$mailbox/$uid` — ported from the legacy
 * `pages/erp/email/[user]/[mailbox]/[uid].tsx`: the folder tree + the
 * single-message view (live IMAP download via `email.getByUid`, with
 * the legacy "attach to order" transfer dialog and attachment
 * downloads).
 *
 * Same recorded notes as the mailbox route — including the step 6.7
 * verification FIX there: the legacy inline `return <ErrorPage
 * statusCode={404} />` for an unknown email client is restored (the
 * stage-D `throw notFound()` from the render was intercepted by the /erp
 * layout's ErrorBoundary and surfaced "Application crashed" instead of a
 * 404). Also kept: the pending-state loading guard, dash-encoded mailbox,
 * dead send modal, hardcoded ErrorBoundary fallbacks. The legacy read the
 * uid path segment through `getQueryAsIntOrNull(router, "uid")` (Next
 * merges path segments into `router.query`); the port feeds the same util
 * the route param, keeping the parseInt/NaN→null semantics.
 */
export const Route = createFileRoute("/erp/email/$user/$mailbox/$uid")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: EmailMessageRoute,
})

function EmailMessageRoute() {
  const { user, mailbox: mailboxParam, uid: uidParam } = Route.useParams()
  const navigate = useNavigate()
  const uuid = useId()
  const t = useTranslation()
  const mailbox: string = mailboxParam.replace("-", "/")
  const uid = getQueryAsIntOrNull({ uid: uidParam }, "uid")
  const [openSendModal, setOpenSendModal] = useState<boolean>(false)
  const isMobile = useIsMobile()

  const { data: emailClients, isLoading } = trpc.email.getAllConfigs.useQuery(
    undefined,
    {
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    },
  )
  const emailClientsIMAP = emailClients
    ? emailClients.filter((client) => client.protocol === "imap")
    : []

  const emailConfig = emailClientsIMAP.filter(
    (emailClient) => emailClient.user === user,
  )[0]
  if (isLoading) {
    // Loading guard — see the mailbox route for the full rationale: legacy
    // rendered a transient 404 while the query was pending; a fatal
    // notFound() here would tear the tree down before the data arrives.
    return (
      <div className="flex gap-4">
        <span>{t.loading}</span>
      </div>
    )
  }
  if (emailConfig === undefined) return <ErrorPage statusCode={404} />

  const currentIMAPuser =
    emailClientsIMAP.map((val, index) => (val.user === user ? index : null)).find((v) => v !== null) ?? 0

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
        // pinned={isMobile ? [0] : []}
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
          <EmailViewApi emailConfig={emailConfig} mailbox={mailbox} id={uid} />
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