// Ported from the legacy app
// (src/page-components/erp/settings/shadcn/TestSonner.tsx) — stage F.
// Recorded: the legacy `cancel.label` cast a ReactNode `as unknown as
// string` to satisfy the old sonner types — kept verbatim (the installed
// sonner version still types it as string).
import Button from "@/components/ui/Button"
import { IconAlertCircle, IconX } from "@tabler/icons-react"
import { toast } from "sonner"

function TestSonner() {
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          toast("Event has been created", {
            description: "Sunday, December 03, 2023 at 9:00 AM",
          })
        }}
      >
        Show Toast
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast("Event has been created", {
            description: "Sunday, December 03, 2023 at 9:00 AM",
            icon: <IconAlertCircle />,
            position: "bottom-center",
            dismissible: true,
            cancel: {
              label: <IconX /> as unknown as string,
              onClick: () => {
                console.log("clicked")
              },
            },
            cancelButtonStyle: {
              width: "1.8rem",
              height: "1.8rem",
            },
          })
        }
      >
        Show Toast
      </Button>
    </>
  )
}

export default TestSonner
