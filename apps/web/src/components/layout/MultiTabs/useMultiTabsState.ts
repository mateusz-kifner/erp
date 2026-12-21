import { type UseListStateHandlers, useListState } from "@mantine/hooks"
import { useSearch } from "@tanstack/react-router"
import { type Dispatch, type SetStateAction, useState } from "react"

function useMultiTabsState(
  initialActive?: number,
  initialPinned?: number[]
  // cacheKey?: string,
): {
  active: number | undefined
  pinned: number[]
  setActive: Dispatch<SetStateAction<number | undefined>>
  pinnedHandler: UseListStateHandlers<number>
} {
  const [active, setActive] = useState<number | undefined>(initialActive)
  const [pinned, pinnedHandler] = useListState<number>(initialPinned ?? [])
  // Legacy read `router.query["select-tab"]` (Next.js). The raw search is
  // read unvalidated here because `select-tab`/`no-ui` are not part of any
  // route's `validateSearch` schema — they only ever appear in the
  // focus-mode popup window Workspace opens on middle-click.
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const selectTab = search["select-tab"]
  if (selectTab !== undefined && !Array.isArray(selectTab)) {
    return {
      setActive,
      pinnedHandler,
      active: Number.parseInt(String(selectTab)),
      pinned: [],
    }
  }

  return { active, pinned, setActive, pinnedHandler }
}

export default useMultiTabsState
