// New-conversation dialog (step 4 stage C) — design §7.2 "New-DM
// affordance": a user picker over the employee list. The design names
// the employee-object picker pattern the order domain established
// (MultiSelect/Command-based, "not a new component") — apps/web has no
// MultiSelect primitive (that lives in packages/ui, which apps/web does
// not import — design §7.3), so the picker is built on the app-local
// `Command` (cmdk) over `user.simpleSearch` (the established people
// search — the user page's ApiList uses the same procedure), with
// server-side search (`shouldFilter={false}`) and a 200 ms debounce
// (the ApiList pattern).
//
// Recorded decisions:
// - The list is filtered to the chat-eligible roles (employee/manager/
//   admin — the `requireEmployee` gate's threshold) and excludes the
//   current user; `simpleSearch` has no role filter and the seeded user
//   base is small (itemsPerPage 50 covers it).
// - DM mode: one click on a person → `chat.conversations.createDm`
//   (find-or-create — an existing pair DM navigates straight to it).
// - Group mode: title + multi-select members → `chat.conversations.
//   createGroup`; the create button needs a non-empty title and ≥ 1
//   member (the router enforces both — BAD_REQUEST/FORBIDDEN — the UI
//   just prevents the pointless click).
import { useDebouncedValue } from "@mantine/hooks"
import { useTranslation } from "@bluevoid/i18n"
import { IconCheck, IconUsers } from "@tabler/icons-react"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/Avatar"
import Button from "@/components/ui/Button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/Command"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog"
import { Input } from "@/components/ui/Input"
import { trpc } from "@/lib/trpc"
import { cn } from "@/utils/cn"

type DialogMode = "dm" | "group"

/** Chat-eligible roles (the requireEmployee threshold and above). */
const CHAT_ELIGIBLE_ROLES = new Set(["employee", "manager", "admin"])

interface NewConversationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentUserId: string | null
}

function NewConversationDialog({
  open,
  onOpenChange,
  currentUserId,
}: NewConversationDialogProps) {
  const t = useTranslation()
  const utils = trpc.useUtils()
  const navigate = useNavigate()

  const [mode, setMode] = useState<DialogMode>("dm")
  const [query, setQuery] = useState("")
  const [groupTitle, setGroupTitle] = useState("")
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [debouncedQuery] = useDebouncedValue(query, 200)

  // Reset the dialog state on every close (fresh search/selection each open).
  useEffect(() => {
    if (!open) {
      setMode("dm")
      setQuery("")
      setGroupTitle("")
      setSelectedIds(new Set())
    }
  }, [open])

  const { data: searchResult } = trpc.user.simpleSearch.useQuery(
    {
      keys: ["name", "email"],
      query: debouncedQuery.trim() || undefined,
      itemsPerPage: 50,
      sort: { id: "name", desc: false },
    },
    { enabled: open }
  )

  // No type predicate here on purpose: the rows are the drizzle
  // `users` table rows (id/name/email/image/role + metadata), and a
  // hand-written `Person` shape does not narrow cleanly against the
  // inferred role enum (`UserRole | null | undefined`). Plain filter —
  // the inferred row type carries everything the picker renders.
  const people = (searchResult?.results ?? []).filter(
    (user) =>
      user.id !== currentUserId &&
      user.role !== null &&
      CHAT_ELIGIBLE_ROLES.has(user.role)
  )

  const goToConversation = (conversationId: number) => {
    void utils.chat.conversations.list.invalidate()
    onOpenChange(false)
    void navigate({
      to: "/erp/chat/$conversationId",
      params: { conversationId: String(conversationId) },
    })
  }

  const createDm = trpc.chat.conversations.createDm.useMutation({
    onSuccess: (conversation) => goToConversation(conversation.id),
    onError: (error) => toast.error(error.message),
  })

  const createGroup = trpc.chat.conversations.createGroup.useMutation({
    onSuccess: (conversation) => goToConversation(conversation.id),
    onError: (error) => toast.error(error.message),
  })

  const togglePerson = (userId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(userId)) {
        next.delete(userId)
      } else {
        next.add(userId)
      }
      return next
    })
  }

  const canCreateGroup = groupTitle.trim().length > 0 && selectedIds.size > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t.chat.new_conversation}</DialogTitle>
          <DialogDescription className="sr-only">
            {t.chat.new_conversation}
          </DialogDescription>
        </DialogHeader>

        {/* Mode toggle */}
        <div className="flex gap-2">
          <Button
            variant={mode === "dm" ? "default" : "outline"}
            size="sm"
            className="flex-1"
            onClick={() => setMode("dm")}
          >
            {t.chat.new_dm}
          </Button>
          <Button
            variant={mode === "group" ? "default" : "outline"}
            size="sm"
            className="flex-1"
            onClick={() => setMode("group")}
          >
            {t.chat.new_group}
          </Button>
        </div>

        {mode === "group" && (
          <Input
            value={groupTitle}
            onChange={(event) => setGroupTitle(event.target.value)}
            placeholder={t.chat.group_title}
            aria-label={t.chat.group_title}
            maxLength={100}
          />
        )}

        {/* People picker */}
        <Command shouldFilter={false} className="rounded-md border">
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={t.chat.search_people}
          />
          <CommandList className="max-h-64">
            <CommandEmpty>{t.chat.no_people}</CommandEmpty>
            <CommandGroup heading={t.chat.pick_members}>
              {people.map((person) => {
                const selected = selectedIds.has(person.id)
                return (
                  <CommandItem
                    key={person.id}
                    value={person.id}
                    onSelect={() => {
                      if (mode === "dm") {
                        createDm.mutate({ userId: person.id })
                      } else {
                        togglePerson(person.id)
                      }
                    }}
                    className="gap-2"
                  >
                    <Avatar className="h-8 w-8">
                      {person.image ? (
                        <AvatarImage src={person.image} alt="" />
                      ) : null}
                      <AvatarFallback>
                        {(person.name ?? "?").trim().charAt(0).toUpperCase() ||
                          "?"}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm">
                        {person.name ?? person.id}
                      </span>
                      {person.email && (
                        <span className="truncate text-xs text-muted-foreground">
                          {person.email}
                        </span>
                      )}
                    </div>
                    {mode === "group" && (
                      <span
                        className={cn(
                          "flex h-5 w-5 items-center justify-center rounded border",
                          selected
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-input"
                        )}
                      >
                        {selected && <IconCheck className="h-3.5 w-3.5" />}
                      </span>
                    )}
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>

        {mode === "group" && (
          <Button
            disabled={!canCreateGroup || createGroup.isPending}
            onClick={() =>
              createGroup.mutate({
                title: groupTitle.trim(),
                userIds: [...selectedIds],
              })
            }
          >
            <IconUsers />
            {t.chat.create}
            {selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  )
}

export default NewConversationDialog
