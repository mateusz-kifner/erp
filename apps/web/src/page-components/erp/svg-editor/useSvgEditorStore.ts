// The ONLY React seam (step 6.8, stage S5 — plan §3.4, ported verbatim from
// the spike that proved the path: 16/16 dev + 13/13 prod probes, plan §1.2).
// Components subscribe to slices of the plain-TS editor store through
// useSyncExternalStore; the core package (@bluevoid/svg-editor) never sees
// React, and nothing outside this file subscribes to the store.
//
// Selector contract: pure, stable identity (module-level functions),
// returning primitives or references that live INSIDE the snapshot (never
// fresh objects).
//
// The three rules recorded with the hook (§3.4):
//
// 1. Stores are FACTORIES PER EDITOR INSTANCE (useState(() =>
//    createEditorStore())), never module singletons — server requests must
//    not share state, and the pinned server snapshot then equals the
//    deterministic initial document.
// 2. Object-returning selectors are safe because the memo cache keys on the
//    snapshot reference (a selector rebuilding objects re-renders per
//    commit — bounded, never looping; an isEqual guard is a recorded
//    refinement, not v1).
// 3. Render bodies stay pure — the spike's hydration lesson (§1.2): no side
//    effects, no counters, no Date.now() in render.
import { useCallback, useRef, useSyncExternalStore } from "react"

import type { ExternalStore } from "@bluevoid/svg-editor"

export function useSvgEditorStore<T, S>(
  store: ExternalStore<T>,
  selector: (s: T) => S
): S {
  const cache = useRef<{ snap: T | undefined; value: S | undefined }>({
    snap: undefined,
    value: undefined,
  })
  const getSnapshot = useCallback(() => {
    const snap = store.getSnapshot()
    const cached = cache.current
    if (cached.snap === snap && cached.value !== undefined) return cached.value
    const value = selector(snap) // memoized per snapshot reference —
    cache.current = { snap, value } // the fix for the classic uncached-loop
    return value
  }, [store, selector])
  const getServerSnapshot = useCallback(
    () => selector(store.getServerSnapshot()), // deterministic SSR/hydration (§1.2)
    [store, selector]
  )
  return useSyncExternalStore(store.subscribe, getSnapshot, getServerSnapshot)
}
