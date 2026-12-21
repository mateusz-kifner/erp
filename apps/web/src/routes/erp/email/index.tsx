import {
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router"

import { useTranslation } from "@bluevoid/i18n"
import { trpc } from "@/lib/trpc"
import { requireEmployee } from "@/server/rbac"
import EmailSendModal from "@/page-components/erp/email/EmailSendModal"
import Workspace from "@/components/layout/Workspace"
import { useEffect, useState } from "react"

/**
 * `/erp/email` — ported from the legacy `pages/erp/email/index.tsx`.
 *
 * Legacy behavior kept: fetch the current user's email configs; while
 * loading (or when IMAP clients exist) show "Loading..." and redirect to
 * the first IMAP client's INBOX; otherwise show the "No emails
 * configured" Workspace state. The legacy `getServerSideProps =
 * createRedirectByRole("employee")` became the `beforeLoad` gate below.
 *
 * Recorded deviations (stage D):
 * - The legacy redirect used the relative `./email/${user}/INBOX` (Next
 *   resolves it against the current path as a file); the port navigates
 *   to the absolute route — same destination.
 * - The legacy `EmailSendModal` onClose pushed to `/erp/client/${id}` —
 *   a route that never existed (dead code: the modal is never opened,
 *   the pencil Tab that toggled it is commented out in legacy too). The
 *   port keeps the dead modal but drops the dead navigation.
 * - "Loading..." / "No emails configured" are i18n keys (`loading`,
 *   `no_emails_configured`) per the stage's i18n requirement.
 */
export const Route = createFileRoute("/erp/email/")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: EmailRoute,
})

function EmailRoute() {
  const { data: emailClients, isLoading } =
    trpc.email.getAllConfigs.useQuery(undefined, {
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
    })
  const [openSendModal, setOpenSendModal] = useState<boolean>(false)
  const t = useTranslation()

  const navigate = useNavigate()

  const emailClientsIMAP = emailClients
    ? emailClients.filter((client) => client.protocol === "imap")
    : []

  useEffect(() => {
    if (
      emailClientsIMAP.length > 0 &&
      emailClientsIMAP[0]?.user !== undefined
    )
      // String() keeps the legacy template-string interpolation for a
      // null credential user (legacy URL would read ".../null/INBOX" and
      // 404 on the next page — same behavior here).
      navigate({
        to: "/erp/email/$user/$mailbox",
        params: { user: String(emailClientsIMAP[0].user), mailbox: "INBOX" },
        replace: true,
      }).catch(console.log)
  }, [emailClientsIMAP.length])

  return (
    <div className="flex gap-4">
      {!!isLoading || emailClientsIMAP.length > 0 ? (
        <span>{t.loading}</span>
      ) : (
        <div className="flex gap-4">
          <Workspace>
            <span>{t.no_emails_configured}</span>
          </Workspace>
          <EmailSendModal
            opened={openSendModal}
            onClose={() => {
              setOpenSendModal(false)
            }}
          />
        </div>
      )}
    </div>
  )
}