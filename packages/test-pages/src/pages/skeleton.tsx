import { useState } from "react"

import { Button, Skeleton } from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestSkeleton() {
  const [loading, setLoading] = useState(true)

  return (
    <div className="flex w-full max-w-sm flex-col gap-6">
      <TestSection title="Loading toggle — skeleton vs content">
        <div className="flex flex-col gap-4">
          {loading ? (
            <div className="flex items-center gap-4">
              <Skeleton className="size-12 rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <div className="flex size-12 items-center justify-center rounded-full bg-muted font-medium">
                BV
              </div>
              <div className="flex flex-col">
                <span className="text-sm font-medium">BlueVoid ERP</span>
                <span className="text-xs text-muted-foreground">
                  Content loaded — toggle back below.
                </span>
              </div>
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={() => setLoading((value) => !value)}
          >
            {loading ? "Load content" : "Back to skeleton"}
          </Button>
        </div>
      </TestSection>

      <TestSection title="Standalone">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-24 w-full rounded-md" />
      </TestSection>
    </div>
  )
}