// Chat page (step 4 stage C) — docs/step4-ws-design.md §7: the two-pane
// layout (list + thread/empty state), ONE firehose subscription for the
// whole page (./useChatEvents), the conversations.list query and the
// new-conversation dialog. Height is `100dvh - 3.5rem` because
// LayoutERP's main is `pt-14` (the fixed h-14 Header) — the page fills
// the remaining viewport without scrolling the document itself.
//
// Mobile (design §7: swap): when a conversation is selected the list
// pane hides and the thread takes the full width (back button in the
// thread header); with no selection only the list shows.
import { useTranslation } from "@bluevoid/i18n"
import { IconMessageCircle2 } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"

import { useIsMobile } from "@/hooks/useIsMobile"
import { authClient } from "@/lib/auth-client"
import { useAppShortcut } from "@/lib/shortcuts/ShortcutsProvider"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

import ConversationList from "./ConversationList"
import ConversationThread from "./ConversationThread"
import NewConversationDialog from "./NewConversationDialog"
import { useChatEvents } from "./useChatEvents"

interface ChatPageProps {
  /** Selected conversation (route param), or null (list-only state). */
  conversationId: number | null
}

function ChatPage({ conversationId }: ChatPageProps) {
  const t = useTranslation()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const [newConversationOpen, setNewConversationOpen] = useState(false)

  // 6.9: Alt+N — this page's create action (the new-conversation dialog),
  // the same state the list's + button drives. No-op without the
  // ShortcutsProvider.
  useAppShortcut("new", () => setNewConversationOpen(true))

  const { data: session } = authClient.useSession()
  const currentUserId = session?.user.id ?? null

  const { presence, isReconnecting } = useChatEvents()
  const isOnline = (userId: string) => presence[userId] === true

  const conversationsQuery = trpc.chat.conversations.list.useQuery(undefined, {
    retry: false,
  })
  const conversations = conversationsQuery.data

  const selectedConversation =
    conversationId !== null
      ? conversations?.find(
          (conversation) => conversation.id === conversationId
        )
      : undefined

  const selectConversation = (id: number) => {
    void navigate({
      to: "/erp/chat/$conversationId",
      params: { conversationId: String(id) },
    })
  }

  const showThreadPane = conversationId !== null
  const listVisible = !showThreadPane || !isMobile
  const threadVisible = showThreadPane

  return (
    <div className="flex h-[calc(100dvh-3.5rem)]">
      <aside
        className={cn(
          "h-full w-full shrink-0 border-r md:w-80 lg:w-96",
          !listVisible && "hidden md:block"
        )}
      >
        <ConversationList
          conversations={conversations}
          isLoading={conversationsQuery.isLoading}
          currentUserId={currentUserId}
          isOnline={isOnline}
          selectedConversationId={conversationId}
          onSelect={selectConversation}
          onNewConversation={() => setNewConversationOpen(true)}
          isReconnecting={isReconnecting}
        />
      </aside>

      <main
        className={cn(
          "h-full min-w-0 flex-1",
          !threadVisible && "hidden md:block"
        )}
      >
        {threadVisible ? (
          <ConversationThread
            key={conversationId}
            conversationId={conversationId as number}
            conversation={selectedConversation}
            conversationsLoading={conversationsQuery.isLoading}
            currentUserId={currentUserId}
            isOnline={isOnline}
            onBack={
              isMobile ? () => void navigate({ to: "/erp/chat" }) : undefined
            }
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <IconMessageCircle2 className="h-12 w-12 text-muted-foreground" />
            <p className="text-sm text-muted-foreground">
              {t.chat.select_conversation}
            </p>
          </div>
        )}
      </main>

      <NewConversationDialog
        open={newConversationOpen}
        onOpenChange={setNewConversationOpen}
        currentUserId={currentUserId}
      />
    </div>
  )
}

export default ChatPage
