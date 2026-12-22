import { toast } from "sonner"

import { Button, Toaster } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestSonner() {
  return (
    <div className="flex flex-col gap-6">
      {/* The package's Toaster — sonner's toast bus is shared with the app
          because both resolve the same sonner instance (2.0.8). */}
      <Toaster position="bottom-right" />

      <TestSection title="Fire toasts — they stack in the bottom-right">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => toast("Simple message")}>Default</Button>
          <Button variant="outline" onClick={() => toast.success("Saved")}>
            Success
          </Button>
          <Button
            variant="outline"
            onClick={() => toast.error("Something broke")}
          >
            Error
          </Button>
          <Button variant="outline" onClick={() => toast.warning("Careful")}>
            Warning
          </Button>
          <Button variant="outline" onClick={() => toast.info("FYI")}>
            Info
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast("Undo this?", {
                action: {
                  label: "Undo",
                  onClick: () => toast.success("Undone"),
                },
              })
            }
          >
            With action
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              toast.promise(new Promise((resolve) => setTimeout(resolve, 1200)), {
                loading: "Uploading…",
                success: "Uploaded!",
                error: "Upload failed",
              })
            }
          >
            Promise (1.2s)
          </Button>
        </div>
      </TestSection>
    </div>
  )
}