// @vitest-environment jsdom
// Bridge-hook tests (step 6.8, stage S5 — plan §6 "apps/web" + the §7-S5
// proof: caching discipline, server snapshot, memoized object selectors).
//
// Every test drives the REAL editor store (createEditorStore + its command
// bus) — no mocked state. The plan's bar is "plain-TS store mutations drive
// React re-renders"; the spike proved exactly that path in the real app
// (§1.2), these tests pin it down durably at the app level.
//
// Commit counting happens in useEffect (it runs only on COMMITTED renders —
// a useSyncExternalStore bailout skips it), never in a render-body counter:
// §1.2 lesson 2 bans render-phase side effects in shipped code, and harness
// instrumentation is the test's business, not the hook's.
import { act, cleanup, renderHook } from "@testing-library/react"
import { renderToString } from "react-dom/server"
import { hydrateRoot } from "react-dom/client"
import { createElement, useEffect } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  createDefaultStyle,
  createEditorStore,
  createExternalStore,
  createInitialState,
  createShapeIdFactory,
  IDENTITY_MATRIX,
  SELECT_TOOL_ID,
} from "../index"
import type {
  EditorState,
  ExternalStore,
  RectShape,
} from "../index"
import type { Root } from "react-dom/client"

import { useSvgEditorStore } from "./useSvgEditorStore"

// Module-level selectors — the plan's selector contract (§3.4): pure, stable
// identity. The caching tests deliberately VIOLATE the contract (inline,
// fresh-object selectors) to prove the memo cache survives the worst case.
const selectTool = (s: EditorState): string => s.activeToolId
const selectShapeCount = (s: EditorState): number => s.document.shapes.length
const selectShapes = (s: EditorState) => s.document.shapes
const selectZoom = (s: EditorState): number => s.view.zoom

const nextId = createShapeIdFactory()

function makeRect(): RectShape {
  return {
    id: nextId(),
    kind: "rect",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  }
}

/**
 * renderHook + a commit counter. `renders()` counts committed renders only
 * (effect-driven — bailouts are invisible), which is what the plan's "no
 * phantom renders" / "bounded renders" claims are about. The return type is
 * inferred (RTL's renderHook result is `RenderHookResult`, not `RenderResult`).
 */
function mountTracked<S>(
  store: ExternalStore<EditorState>,
  selector: (s: EditorState) => S
) {
  let renders = 0
  const hook = renderHook(() => {
    const value = useSvgEditorStore(store, selector)
    useEffect(() => {
      renders += 1
    })
    return value
  })
  return { result: hook.result, renders: () => renders }
}

/** Server probe: renders the shape count — the value SSR must pin. */
function ServerProbe({ store }: { store: ExternalStore<EditorState> }) {
  const count = useSvgEditorStore(store, selectShapeCount)
  return createElement("div", null, String(count))
}

afterEach(() => {
  cleanup()
})

describe("useSvgEditorStore — real store: plain-TS mutations drive re-renders", () => {
  it("renders the initial slice, then re-renders when a command commits", () => {
    const { store, commands } = createEditorStore()
    const { result, renders } = mountTracked(store, selectTool)

    expect(result.current).toBe(SELECT_TOOL_ID)
    expect(renders()).toBe(1)

    // The spike's mutation path minus the timer: the command bus is plain
    // TS; React learns of the change through the store's synchronous
    // notify (§1.2 — "non-React mutation paths drive React").
    act(() => {
      commands.setTool("rect")
    })

    expect(result.current).toBe("rect")
    expect(renders()).toBe(2)
  })

  it("dispatch and undo both re-render document subscribers", () => {
    const { store, commands } = createEditorStore()
    const { result, renders } = mountTracked(store, selectShapeCount)

    expect(result.current).toBe(0)

    act(() => {
      commands.dispatch({ type: "add-shape", shape: makeRect() })
    })
    expect(result.current).toBe(1)
    expect(renders()).toBe(2)

    act(() => {
      commands.undo()
    })
    expect(result.current).toBe(0)
    expect(renders()).toBe(3)
  })

  it("commits that leave the selected slice alone do NOT re-render (no phantom renders)", () => {
    const { store, commands } = createEditorStore()
    const { result, renders } = mountTracked(store, selectTool)

    act(() => {
      commands.setTool("rect")
    })
    expect(renders()).toBe(2)

    // Document + view commits leave activeToolId untouched: getSnapshot
    // returns the identical value and React bails out — the spike's "tick
    // readout re-rend +0 times on an ops-only commit" (§1.2), pinned.
    act(() => {
      commands.dispatch({ type: "add-shape", shape: makeRect() })
    })
    act(() => {
      commands.setView({ zoom: 2 })
    })

    expect(result.current).toBe("rect")
    expect(renders()).toBe(2)
  })
})

describe("useSvgEditorStore — snapshot caching: the uncached-loop failure mode stays fixed", () => {
  it("object-returning selectors re-render once per commit — bounded, never looping (§3.4 rule 2)", () => {
    const { store, commands } = createEditorStore()
    // Deliberately violates the selector contract: inline identity + a fresh
    // object per call — the worst case for the memo cache. The naive uncached
    // getter loops HERE (spike-proven, §1.2); the hook's per-snapshot memo
    // must absorb it.
    let selectorCalls = 0
    const selector = (s: EditorState): { zoom: number; panX: number } => {
      selectorCalls += 1
      return { zoom: s.view.zoom, panX: s.view.panX }
    }
    const { result, renders } = mountTracked(store, selector)

    expect(result.current).toEqual({ zoom: 1, panX: 0 })
    expect(renders()).toBe(1)
    // THE memoization invariant: React calls getSnapshot repeatedly (render
    // pass + tearing check, ≥ 2× per commit); the cache absorbs every
    // redundant pass, so the selector runs exactly ONCE per committed
    // snapshot. A naive getter would run it per pass and trip React's
    // consistency check into the loop (the next test pins the silence).
    expect(selectorCalls).toBe(1)

    // Unrelated commit: the store root version changed, so React re-checks
    // and the object selector rebuilds — ONE bounded re-render (the plan's
    // §3.4 rule 2 verbatim: "a selector rebuilding objects re-renders per
    // commit — bounded, never looping"). Values are equal; the render count
    // is what proves boundedness.
    act(() => {
      commands.dispatch({ type: "add-shape", shape: makeRect() })
    })
    expect(result.current).toEqual({ zoom: 1, panX: 0 })
    expect(renders()).toBe(2)
    expect(selectorCalls).toBe(2)

    // Real change: one more bounded render carrying the new values.
    act(() => {
      commands.setView({ zoom: 2 })
    })
    expect(result.current).toEqual({ zoom: 2, panX: 0 })
    expect(renders()).toBe(3)
    expect(selectorCalls).toBe(3)
  })

  it("React 19 dev emits no 'getSnapshot should be cached' warning", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      const { store, commands } = createEditorStore()
      const selector = (s: EditorState): { zoom: number } => ({
        zoom: s.view.zoom,
      })
      const { result } = renderHook(() => useSvgEditorStore(store, selector))

      for (let i = 0; i < 5; i += 1) {
        act(() => {
          commands.setView({ zoom: 1 + i * 0.5 })
        })
      }
      act(() => {
        commands.dispatch({ type: "add-shape", shape: makeRect() })
      })

      // The loop commits landed (the first setView is a no-op at zoom 1 —
      // the silent no-commit path, pinned again here for free).
      expect(result.current.zoom).toBe(3)
      // The pitfall's signature (react-dom-client.development.js:8512 per
      // the spike): a fresh getSnapshot result per call trips React's dev
      // warning and the infinite loop. The memoized bridge stays silent —
      // and emits NO console error of any kind (act hygiene included).
      expect(errors).not.toHaveBeenCalled()
    } finally {
      errors.mockRestore()
    }
  })
})

describe("useSvgEditorStore — SSR parity: getServerSnapshot keeps hydration clean", () => {
  it("server rendering sees the PINNED initial state even after client commits", () => {
    const { store, commands } = createEditorStore()

    // Client commits BEFORE the "server render": the pinned snapshot must
    // not see them (§3.4 rule 1) — every request's SSR markup is the
    // deterministic initial document, whatever any client did.
    act(() => {
      commands.dispatch({ type: "add-shape", shape: makeRect() })
      commands.setTool("rect")
    })
    expect(store.getSnapshot().document.shapes).toHaveLength(1)

    const markup = renderToString(createElement(ServerProbe, { store }))
    const again = renderToString(createElement(ServerProbe, { store }))

    expect(markup).toContain("<div>0</div>")
    expect(again).toBe(markup) // determinism: same pinned state → same bytes
  })

  it("hydrates that exact markup without a mismatch, then catches up to the live store", () => {
    const { store, commands } = createEditorStore()
    act(() => {
      commands.dispatch({ type: "add-shape", shape: makeRect() })
    })

    // 1. The "server": deterministic markup from the pinned snapshot.
    const markup = renderToString(createElement(ServerProbe, { store }))
    expect(markup).toContain("<div>0</div>")

    // 2. The "client": hydrate exactly that markup. The hydration pass
    // reads getServerSnapshot (0) — server and client agree, no mismatch.
    // Post-hydration, useSyncExternalStore's effect notices the live
    // snapshot differs and re-renders to 1: the designed catch-up, not a
    // mismatch. (The route-level hydration probe stays with S7 per plan
    // §6 gating — this is the component-level proof for S5.)
    const container = document.createElement("div")
    container.innerHTML = markup
    document.body.append(container)

    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    let root: Root | undefined
    try {
      act(() => {
        root = hydrateRoot(container, createElement(ServerProbe, { store }))
      })

      const mismatchErrors = errors.mock.calls.filter(([message]) =>
        /hydrat|mismatch/i.test(String(message))
      )
      expect(mismatchErrors).toEqual([])
      expect(errors).not.toHaveBeenCalled()
      // The catch-up completed inside the act flush: the DOM shows the
      // live state (1 shape), the subscription is live post-hydration.
      expect(container.textContent).toBe("1")
    } finally {
      act(() => {
        root?.unmount()
      })
      errors.mockRestore()
      container.remove()
    }
  })
})

describe("useSvgEditorStore — subscription lifecycle", () => {
  it("mount subscribes exactly once; unmount unsubscribes (no listener leak)", () => {
    const store = createExternalStore(createInitialState())
    expect(store.getListenerCount()).toBe(0)

    const { unmount } = renderHook(() => useSvgEditorStore(store, selectTool))
    expect(store.getListenerCount()).toBe(1)

    unmount()
    expect(store.getListenerCount()).toBe(0)

    // A post-unmount commit reaches nobody — no errors, no zombie listener.
    store.set((s) => ({ ...s, activeToolId: "rect" }))
    expect(store.getListenerCount()).toBe(0)
    expect(store.getSnapshot().activeToolId).toBe("rect")
  })

  it("two hooks on one store each track their own slice", () => {
    const { store, commands } = createEditorStore()
    const tool = mountTracked(store, selectTool)
    const zoom = mountTracked(store, selectZoom)

    act(() => {
      commands.setView({ zoom: 4 })
    })

    expect(zoom.result.current).toBe(4)
    expect(zoom.renders()).toBe(2)
    expect(tool.result.current).toBe(SELECT_TOOL_ID)
    expect(tool.renders()).toBe(1) // untouched slice → bailout
  })

  it("a selector returning a reference inside the snapshot keeps it until that slice changes", () => {
    const { store, commands } = createEditorStore()
    const { result } = mountTracked(store, selectShapes)

    const initialShapes = result.current
    expect(initialShapes).toHaveLength(0)

    act(() => {
      commands.setTool("rect") // unrelated slice — the reference must hold
    })
    expect(result.current).toBe(initialShapes)

    act(() => {
      commands.dispatch({ type: "add-shape", shape: makeRect() })
    })
    expect(result.current).not.toBe(initialShapes)
    expect(result.current).toHaveLength(1)
  })
})
