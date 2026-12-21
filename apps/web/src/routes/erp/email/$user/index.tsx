import {
  createFileRoute,
  redirect,
  useNavigate,
} from "@tanstack/react-router"

import { useTranslation } from "@bluevoid/i18n"
import { requireEmployee } from "@/server/rbac"
import { useEffect } from "react"

/**
 * `/erp/email/$user` — ported from the legacy
 * `pages/erp/email/[user]/index.tsx`: a Loading interstitial that
 * immediately redirects to the user's INBOX (the legacy relative
 * `./${user}/INBOX` becomes the absolute route below — same
 * destination). Same employee gate as the legacy page.
 */
export const Route = createFileRoute("/erp/email/$user/")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: EmailClientRoute,
})

function EmailClientRoute() {
  const { user } = Route.useParams()
  const navigate = useNavigate()
  const t = useTranslation()

  // The legacy guard `router.query.user !== undefined` is unreachable
  // here: the route param is always defined (recorded, stage D).
  useEffect(() => {
    navigate({
      to: "/erp/email/$user/$mailbox",
      params: { user, mailbox: "INBOX" },
      replace: true,
    }).catch(console.log)
  }, [user])

  return (
    <div className="flex gap-4">
      <span>{t.loading}</span>
    </div>
  )
}