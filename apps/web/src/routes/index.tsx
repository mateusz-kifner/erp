import { createFileRoute } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { trpc } from "@/lib/trpc"

export const Route = createFileRoute("/")({ component: App })

function App() {
  const ping = trpc.ping.useQuery()

  return (
    <div className="flex min-h-svh p-6">
      <div className="flex max-w-md min-w-0 flex-col gap-4 text-sm leading-loose">
        <div>
          <h1 className="font-medium">Project ready!</h1>
          <p>You may now add components and start building.</p>
          <p>We&apos;ve already added the button component for you.</p>
          <Button className="mt-2">Button</Button>
        </div>
        <p className="text-muted-foreground">
          tRPC ping:{" "}
          {ping.isPending
            ? "…"
            : ping.data?.ok
              ? `ok (${ping.data.now})`
              : "failed"}
        </p>
      </div>
    </div>
  )
}
