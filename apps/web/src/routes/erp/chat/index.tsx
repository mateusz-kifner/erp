import { createFileRoute, redirect } from "@tanstack/react-router"

import ChatPage from "@/page-components/erp/chat/ChatPage"
import { requireEmployee } from "@/server/rbac"

/**
 * `/erp/chat` — live text chat (step 4, docs/step4-ws-design.md §7/§8):
 * the two-pane chat (conversation list + thread). Greenfield route —
 * no legacy page; the gate mirrors the chat router's own
 * `employeeProcedure` (design §5.3: the UI gate lands with the stage-C
 * routes, `requireEmployee` in src/server/rbac.ts).
 *
 * The conversation list pane renders here; selecting a conversation
 * navigates to /erp/chat/$conversationId (the thread route).
 */
export const Route = createFileRoute("/erp/chat/")({
  beforeLoad: async () => {
    const gate = await requireEmployee()
    if (!gate.ok) throw redirect({ href: gate.redirectTo })
  },
  component: ChatIndexRoute,
})

function ChatIndexRoute() {
  return <ChatPage conversationId={null} />
}
