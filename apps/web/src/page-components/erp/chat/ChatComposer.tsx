// Chat composer (step 4 stage C) — design §7.2: "composer = Textarea
// (Enter sends, Shift+Enter newline) + send Button".
//
// The send itself is owned by ./ConversationThread (optimistic insert +
// reconciliation + the 429 path); the composer is the input surface:
// draft state, Enter/Shift+Enter handling, send button.
import { useTranslation } from "@bluevoid/i18n"
import { IconSend } from "@tabler/icons-react"

import Button from "@/components/ui/Button"
import { Textarea } from "@/components/ui/Textarea"

interface ChatComposerProps {
  value: string
  onChange: (value: string) => void
  onSend: () => void
  /** Server messages of the conversation are not loaded yet (error state). */
  disabled?: boolean
}

function ChatComposer({
  value,
  onChange,
  onSend,
  disabled,
}: ChatComposerProps) {
  const t = useTranslation()

  const trimmed = value.trim()
  const canSend = trimmed.length > 0 && !disabled

  return (
    <div className="border-t p-3">
      <div className="flex items-end gap-2">
        <Textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends, Shift+Enter newline (design §7.2). IME
            // composition must not send mid-composition.
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault()
              if (canSend) onSend()
            }
          }}
          placeholder={t.chat.message_placeholder}
          disabled={disabled}
          rows={1}
          className="max-h-40 min-h-10 resize-none"
          aria-label={t.chat.message_placeholder}
        />
        <Button
          size="icon"
          onClick={onSend}
          disabled={!canSend}
          aria-label={t.chat.send}
          title={t.chat.send}
        >
          <IconSend />
        </Button>
      </div>
    </div>
  )
}

export default ChatComposer
