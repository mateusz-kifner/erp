import {
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router"

import { useTranslation } from "@bluevoid/i18n"
import { type Dispatch, type SetStateAction, useId } from "react"
import { IconMail } from "@tabler/icons-react"

import ErrorPage from "@/components/ErrorPage"
import MultiTabs from "@/components/layout/MultiTabs/MultiTabs"
import { Tab } from "@/components/layout/MultiTabs/Tab"
import { useIsMobile } from "@/hooks/useIsMobile"
import EmailClientPage from "@/page-components/erp/email/EmailClientPage"
import { trpc } from "@/lib/trpc"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/email/$user/$mailbox` — ported from the legacy
 * `pages/erp/email/[user]/[mailbox]/index.tsx`; REWRITTEN by step 6.4
 * stage S12 (docs/step6-email-modernization-plan.md §4/§7): the route
 * now renders the DB-backed three-pane client (./EmailClientPage —
 * sidebar + list + reading pane) instead of the legacy IMAP-folder-tree
 * + `email.list` card layout.
 *
 * Kept from the port (stage D / step 6.7 fix):
 * - the `beforeLoad` requireEmployee gate,
 * - the pending-state loading interstitial (a fatal notFound() would
 *   tear the tree down before `getAllConfigs` resolves),
 * - the inline `return <ErrorPage statusCode={404} />` for an unknown
 *   email client (step 6.7 verification FIX — notFound() from the render
 *   was intercepted by the /erp layout's ErrorBoundary),
 * - the mailbox segment's legacy dash encoding (single-occurrence
 *   `replace` quirk kept),
 * - the MultiTabs account strip (it portals into the fixed header's
 *   `#HeaderTabs`, so it costs no layout space here).
 *
 * S12 recorded decisions:
 * - `$uid` (the $uid route's segment) is now the DB message id — the
 *   list navigates with the row id; the legacy IMAP-uid deep links are
 *   superseded.
 * - The live IMAP LIST tree (`EmailFolderTree`) is retired from this
 *   surface (plan §0: the database is the client's store); the folder
 *   sidebar is DB-driven (`emailMessage.folderCounts`). The procedures
 *   behind the tree stay mounted.
 * - The dead `EmailSendModal` mount, the `refreshCounter` state hack and
 *   the `uuid`-keyed remount are dropped (compose arrives in S13).
 * - Per-pane ErrorBoundary fallbacks live inside ./EmailClientPage.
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
  const { data: emailClients, isLoading } =
    trpc.email.getAllConfigs.useQuery(undefined, {
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    })
  const isMobile = useIsMobile()

  const emailClientsIMAP = emailClients
    ? emailClients.filter((client) => client.protocol === "imap")
    : []

  const emailConfig = emailClientsIMAP.filter(
    (emailClient) => emailClient.user === user,
  )[0]
  if (isLoading) {
    // Loading guard — see the docblock: pending renders the same
    // interstitial as /erp/email/$user; notFound() stays reserved for a
    // loaded list that genuinely lacks this client.
    return (
      <div className="flex gap-4">
        <span>{t.loading}</span>
      </div>
    )
  }
  if (emailConfig === undefined) return <ErrorPage statusCode={404} />

  const currentIMAPuser =
    emailClientsIMAP.map((val, index) =>
      val.user === user ? index : null,
    ).filter((v) => v !== null)[0] ?? 0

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
    <>
      <MultiTabs
        active={currentIMAPuser}
        setActive={setActive}
        pinned={isMobile ? [0] : []}
      >
        {emailClientsIMAP.map((val, index) => (
          <Tab key={`${uuid}${index}`} leftSection={<IconMail />}>
            {val.user}
          </Tab>
        ))}
      </MultiTabs>

      <EmailClientPage
        emailConfig={emailConfig}
        mailbox={mailbox}
        selectedMessageId={null}
      />
    </>
  )
}