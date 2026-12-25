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
import { getQueryAsIntOrNull } from "@/utils/query"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/email/$user/$mailbox/$uid` — ported from the legacy
 * `pages/erp/email/[user]/[mailbox]/[uid].tsx`; REWRITTEN by step 6.4
 * stage S12 (docs/step6-email-modernization-plan.md §4/§7): the route
 * renders the same three-pane client as the mailbox index, with the
 * message selected (the reading pane replaces the legacy live-IMAP
 * `email.getByUid` single-message view; the attach-to-order flow is kept
 * inside ./EmailReadingPane).
 *
 * Same recorded notes as the mailbox index route — including the step
 * 6.7 verification FIX (inline `<ErrorPage statusCode={404} />` for an
 * unknown client), the pending-state loading guard and the dash-encoded
 * mailbox. The legacy read the uid segment through
 * `getQueryAsIntOrNull(router, "uid")` (Next merges path segments into
 * `router.query`); the port feeds the same util the route param, keeping
 * the parseInt/NaN→null semantics.
 *
 * S12 recorded decision: `$uid` is now the DB message id (`getMessage`
 * takes the DB id) — the legacy IMAP-uid deep links are superseded; a
 * legacy uid URL 404s into the reading pane's not-found card instead of
 * re-downloading from IMAP.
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
  const isMobile = useIsMobile()

  const { data: emailClients, isLoading } =
    trpc.email.getAllConfigs.useQuery(undefined, {
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    })
  const emailClientsIMAP = emailClients
    ? emailClients.filter((client) => client.protocol === "imap")
    : []

  const emailConfig = emailClientsIMAP.filter(
    (emailClient) => emailClient.user === user,
  )[0]
  if (isLoading) {
    // Loading guard — see the mailbox index route for the full rationale.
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
    ).find((v) => v !== null) ?? 0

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
        selectedMessageId={uid}
      />
    </>
  )
}