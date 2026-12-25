// 6.5 B5 (plan §7.5, C11) — gallery demo for the Attachment primitive
// (B1): the email surfaces' shapes — a done card with media + title +
// description + remove action, the xs chip size, and the error state.
import { IconPhoto, IconX } from "@tabler/icons-react"

import {
  Attachment,
  AttachmentAction,
  AttachmentActions,
  AttachmentContent,
  AttachmentDescription,
  AttachmentMedia,
  AttachmentTitle,
} from "@/components/ui/Attachment"
import { Card } from "@/components/ui/Card"

function TestAttachment() {
  return (
    <Card className="bg-white p-2 dark:bg-stone-950">
      <div className="flex flex-wrap items-center gap-2">
        <Attachment state="done">
          <AttachmentMedia>
            <IconPhoto />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>invoice-march.pdf</AttachmentTitle>
            <AttachmentDescription>128 kB</AttachmentDescription>
          </AttachmentContent>
          <AttachmentActions>
            <AttachmentAction aria-label="Remove attachment">
              <IconX className="h-3 w-3" />
            </AttachmentAction>
          </AttachmentActions>
        </Attachment>
        <Attachment size="xs" state="done">
          <AttachmentMedia>
            <IconPhoto />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>chip-xs.pdf</AttachmentTitle>
          </AttachmentContent>
        </Attachment>
        <Attachment size="sm" state="error">
          <AttachmentMedia>
            <IconPhoto />
          </AttachmentMedia>
          <AttachmentContent>
            <AttachmentTitle>upload-failed.pdf</AttachmentTitle>
            <AttachmentDescription>Upload failed</AttachmentDescription>
          </AttachmentContent>
        </Attachment>
      </div>
    </Card>
  )
}

export default TestAttachment