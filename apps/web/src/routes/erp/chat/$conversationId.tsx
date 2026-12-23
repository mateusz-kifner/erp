import { createFileRoute, redirect } from "@tanstack/react-router"

import ChatPage from "@/page-components/erp/chat/ChatPage"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/chat/$conversationId` — one chat thread (step 4,
 * docs/step4-ws-design.md §7). Same `requireEmployee` gate as the
 * index route; an invalid (non-integer) param parses to `null` and the
 * page degrades to the list-only state instead of erroring — the
 * router's procedures return the same FORBIDDEN for "not a member" and
 * "does not exist" anyway (no existence oracle, design §5.3), and the
 * thread component surfaces that as the unavailable state.
 */
export const Route = createFileRoute("/erp/chat/$conversationId")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: ChatThreadRoute,
})

function ChatThreadRoute() {
  const { conversationId } = Route.useParams()
  const parsed = Number.parseInt(conversationId)
  return <ChatPage conversationId={Number.isNaN(parsed) ? null : parsed} />
}
