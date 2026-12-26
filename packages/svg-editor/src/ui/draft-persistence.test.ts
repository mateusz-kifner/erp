// @vitest-environment jsdom
// draft-persistence tests (step 6.8, stage S10; §2.1.4 + §7-S10 app-side
// proof: "debounce (commits within 500 ms → one write), writer skips
// non-document commits, quota error → toast not crash, restore effect calls
// reset + toast, actions.new clears the key, server render untouched").
//
// jsdom + fake timers (the plan's stated recipe). The FACTORY
// (createDraftPersistence) is React-free, so most tests drive it directly;
// the hook's mount/unmount wiring + the getServerSnapshot parity get
// renderHook coverage. sonner is mocked (the toasts ARE the failure-mode
// contract — §2.1.4 names both strings).

import { cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createDefaultDocument,
  createDefaultStyle,
  createEditorStore,
  DRAFT_SCHEMA,
  DRAFT_STORAGE_KEY,
  decodeDraft,
  encodeDraft,
  IDENTITY_MATRIX,
  type EditorDocument,
  type EditorStoreFacade,
} from "../index"
import { toast } from "sonner"

import {
  createDraftPersistence,
  useDraftPersistence,
} from "./draft-persistence"

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

// ---------------------------------------------------------------------------
// Fixtures + harness
// ---------------------------------------------------------------------------

function makeDoc(over: Partial<EditorDocument> = {}): EditorDocument {
  return {
    canvas: { width: 800, height: 600 },
    shapes: [
      {
        id: "s1",
        kind: "rect",
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
    ],
    ...over,
  }
}

/** A second, clearly distinct document (the open-flow / replace tests). */
function makeOtherDoc(): EditorDocument {
  return {
    canvas: { width: 640, height: 480 },
    shapes: [],
  }
}

let setItemSpy: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  // Fake ONLY the timer APIs the writer uses — Date/rAF stay real (the
  // surface's rAF consumers, e.g. PropertiesPanel's gesture end, are
  // untouched by these tests).
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  // The sonner mocks are vi.fn()s whose call history must not leak between
  // tests (no clearMocks in the runner config — recorded).
  vi.clearAllMocks()
  localStorage.clear()
  // Counting writes IS the proof for the debounce/idle-write assertions.
  setItemSpy = vi.spyOn(Storage.prototype, "setItem")
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const storedDraft = (): string | null => localStorage.getItem(DRAFT_STORAGE_KEY)

describe("debounced writer (§2.1.4)", () => {
  it("commits within the 500 ms window produce ONE write (trailing debounce)", () => {
    const facade = createEditorStore(makeDoc())
    const persistence = createDraftPersistence(facade)
    persistence.start()

    // A burst of three document commits (a gesture's worth).
    facade.commands.dispatch({
      type: "add-shape",
      shape: {
        id: "s2",
        kind: "ellipse",
        cx: 5,
        cy: 5,
        rx: 2,
        ry: 2,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
    })
    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 700,
      height: 500,
    })
    facade.commands.dispatch({
      type: "add-shape",
      shape: {
        id: "s3",
        kind: "line",
        x1: 0,
        y1: 0,
        x2: 3,
        y2: 3,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
    })

    vi.advanceTimersByTime(499)
    expect(setItemSpy).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(setItemSpy).toHaveBeenCalledTimes(1)
    // The write carries the FINAL document of the burst.
    const decoded = decodeDraft(storedDraft())
    expect(decoded?.doc).toEqual(facade.store.getSnapshot().document)
    expect(decoded?.doc.shapes).toHaveLength(3)
  })

  it("selection / tool / view commits do NOT write (document-reference discriminator)", () => {
    const facade = createEditorStore(makeDoc())
    const persistence = createDraftPersistence(facade)
    persistence.start()

    facade.commands.select(["s1"]) // selection — not document-mutating
    facade.commands.setTool("rect") // tool — not document-mutating
    facade.commands.setView({ zoom: 2, showGrid: true }) // view — not document-mutating, not persisted
    facade.commands.select([])

    vi.advanceTimersByTime(2000)
    expect(setItemSpy).not.toHaveBeenCalled()
    expect(storedDraft()).toBeNull()
  })

  it("the written value is the versioned envelope (core round-trip)", () => {
    const doc = makeDoc()
    const facade = createEditorStore(doc)
    const persistence = createDraftPersistence(facade)
    persistence.start()

    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    vi.advanceTimersByTime(500)

    const raw = storedDraft()
    expect(raw).not.toBeNull()
    const parsed = JSON.parse(raw as string)
    expect(parsed.schema).toBe(DRAFT_SCHEMA)
    expect(typeof parsed.savedAt).toBe("number")
    // The core decode is the inverse of the writer's encode — lossless.
    expect(decodeDraft(raw)?.doc).toEqual(facade.store.getSnapshot().document)
  })

  it("quota failure → ONE toast, no throw, no crash loop", () => {
    setItemSpy.mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError")
    })
    const facade = createEditorStore(makeDoc())
    const persistence = createDraftPersistence(facade)
    persistence.start()

    expect(() => {
      facade.commands.dispatch({
        type: "set-canvas-size",
        width: 700,
        height: 500,
      })
      vi.advanceTimersByTime(500)
    }).not.toThrow()
    expect(toast.error).toHaveBeenCalledWith("Could not save the draft")
    // The editor keeps working: a later commit retries the write (the toast
    // may repeat per failure burst — never a crash, never a retry loop).
    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 750,
      height: 550,
    })
    vi.advanceTimersByTime(500)
    expect(setItemSpy).toHaveBeenCalledTimes(2)
  })

  it("no idle writes: an untouched document writes nothing further", () => {
    const facade = createEditorStore(makeDoc())
    const persistence = createDraftPersistence(facade)
    persistence.start()

    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    vi.advanceTimersByTime(500)
    expect(setItemSpy).toHaveBeenCalledTimes(1)

    // "Keep on download" (§2.1.4): download never mutates the document —
    // the writer is untouched, so idle time produces no writes.
    vi.advanceTimersByTime(5000)
    expect(setItemSpy).toHaveBeenCalledTimes(1)
  })

  it("dispose flushes a pending write (unmount never loses a committed edit)", () => {
    const facade = createEditorStore(makeDoc())
    const persistence = createDraftPersistence(facade)
    const dispose = persistence.start()

    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    // Unmount INSIDE the debounce window (route change).
    dispose()

    expect(setItemSpy).toHaveBeenCalledTimes(1) // flushed by the dispose
    expect(decodeDraft(storedDraft())?.doc).toEqual(
      facade.store.getSnapshot().document
    )
  })

  it("after dispose: commits schedule nothing", () => {
    const facade = createEditorStore(makeDoc())
    const persistence = createDraftPersistence(facade)
    const dispose = persistence.start()
    dispose()

    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    vi.advanceTimersByTime(2000)
    expect(setItemSpy).not.toHaveBeenCalled()
  })
})

describe("restore — client-only, fail-safe (§2.1.4)", () => {
  it("a stored draft restores via reset + 'Draft restored' toast, WITHOUT re-writing", () => {
    const doc = makeDoc()
    localStorage.setItem(DRAFT_STORAGE_KEY, encodeDraft(doc, 1))
    setItemSpy.mockClear() // the SEED write is not the writer's — count only writer calls
    const facade: EditorStoreFacade = createEditorStore()
    const persistence = createDraftPersistence(facade)
    persistence.start()
    // The restore toast is DEFERRED one tick (it must land after the parent
    // layout's Toaster subscribes — see draft-persistence.ts); flush it.
    vi.advanceTimersByTime(0)

    // The restored document IS the stored one (reset ran).
    expect(facade.store.getSnapshot().document).toEqual(doc)
    expect(toast.success).toHaveBeenCalledWith("Draft restored")
    // The restore must NOT churn the draft: no write is scheduled by it.
    vi.advanceTimersByTime(2000)
    expect(setItemSpy).not.toHaveBeenCalled()
  })

  it("no draft → nothing restored, no toast", () => {
    const facade: EditorStoreFacade = createEditorStore()
    const persistence = createDraftPersistence(facade)
    persistence.start()

    expect(facade.store.getSnapshot().document).toEqual(createDefaultDocument())
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("corrupt JSON draft → discarded fail-safe (no throw, no restore, no toast)", () => {
    localStorage.setItem(DRAFT_STORAGE_KEY, "{corrupt!!")
    const facade: EditorStoreFacade = createEditorStore()
    const persistence = createDraftPersistence(facade)

    expect(() => persistence.start()).not.toThrow()
    expect(facade.store.getSnapshot().document).toEqual(createDefaultDocument())
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("newer-schema draft → discarded fail-safe", () => {
    const future = JSON.stringify({
      schema: DRAFT_SCHEMA + 1,
      doc: makeDoc(),
      savedAt: 1,
    })
    localStorage.setItem(DRAFT_STORAGE_KEY, future)
    const facade: EditorStoreFacade = createEditorStore()
    const persistence = createDraftPersistence(facade)

    expect(() => persistence.start()).not.toThrow()
    expect(facade.store.getSnapshot().document).toEqual(createDefaultDocument())
    expect(toast.success).not.toHaveBeenCalled()
  })
})

describe("clear-on-new / replace-on-open (§2.1.4 + S9 handoff note 3)", () => {
  it("newDocument() leaves NO draft behind (key removed, doc default, stacks cleared)", () => {
    localStorage.setItem(DRAFT_STORAGE_KEY, encodeDraft(makeDoc(), 1))
    const facade: EditorStoreFacade = createEditorStore()
    const persistence = createDraftPersistence(facade)
    persistence.start() // restores the draft
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(1)
    vi.advanceTimersByTime(0) // flush the deferred restore toast

    // The New flow — ONE atomic call (the S9-gap signal).
    persistence.newDocument()

    expect(storedDraft()).toBeNull() // cleared — the old draft is gone
    expect(facade.store.getSnapshot().document).toEqual(createDefaultDocument())
    expect(facade.store.getSnapshot().canUndo).toBe(false)
    expect(toast.success).toHaveBeenCalledTimes(1) // only the restore toasted
  })

  it("newDocument() cancels the write a pending edit had scheduled (writer re-arms after)", () => {
    const facade: EditorStoreFacade = createEditorStore(makeDoc())
    const persistence = createDraftPersistence(facade)
    persistence.start()

    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    persistence.newDocument() // mid-debounce: the pending write must die

    vi.advanceTimersByTime(2000)
    expect(storedDraft()).toBeNull() // no zombie draft from the cancelled burst
    expect(facade.store.getSnapshot().document).toEqual(createDefaultDocument())

    // The writer re-arms: the next edit persists again.
    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 1024,
      height: 768,
    })
    vi.advanceTimersByTime(500)
    expect(storedDraft()).not.toBeNull()
    expect(decodeDraft(storedDraft())?.doc.shapes).toHaveLength(0)
  })

  it("open flow: commands.reset(importedDoc) REPLACES the single draft slot", () => {
    // S11's open loads through the bus's reset() — the writer needs NO
    // open-side hook: the document-reference change replaces the draft.
    localStorage.setItem(DRAFT_STORAGE_KEY, encodeDraft(makeDoc(), 1))
    const facade: EditorStoreFacade = createEditorStore()
    const persistence = createDraftPersistence(facade)
    persistence.start() // restored makeDoc()
    expect(decodeDraft(storedDraft())?.doc).toEqual(makeDoc())

    facade.commands.reset(makeOtherDoc()) // ← the S11 open flow
    vi.advanceTimersByTime(500)

    expect(decodeDraft(storedDraft())?.doc).toEqual(makeOtherDoc())
  })
})

describe("hook wiring + hydration safety (§2.1.4, S5 contract)", () => {
  it("the hook restores on mount (client-only effect) and flushes on unmount", () => {
    localStorage.setItem(DRAFT_STORAGE_KEY, encodeDraft(makeDoc(), 1))
    setItemSpy.mockClear() // count only WRITER calls (the seed is not the writer)
    const facade: EditorStoreFacade = createEditorStore()

    const { result, unmount } = renderHook(() => useDraftPersistence(facade))
    vi.advanceTimersByTime(0) // flush the deferred restore toast
    expect(facade.store.getSnapshot().document).toEqual(makeDoc())
    expect(toast.success).toHaveBeenCalledWith("Draft restored")
    expect(typeof result.current.newDocument).toBe("function")

    // A commit inside the debounce window, then unmount → the dispose flushes.
    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    unmount()
    expect(setItemSpy).toHaveBeenCalledTimes(1)
    expect(decodeDraft(storedDraft())?.doc.canvas.width).toBe(640)
  })

  it("the hook's controller.newDocument() clears the draft through the page wiring", () => {
    localStorage.setItem(DRAFT_STORAGE_KEY, encodeDraft(makeDoc(), 1))
    const facade: EditorStoreFacade = createEditorStore()

    const { result } = renderHook(() => useDraftPersistence(facade))
    result.current.newDocument()

    expect(storedDraft()).toBeNull()
    expect(facade.store.getSnapshot().document).toEqual(createDefaultDocument())
  })

  it("server snapshot stays PINNED after a client restore (getServerSnapshot parity)", () => {
    // The hydration contract (§1.2/§3.4/S5): SSR + the hydration pass render
    // the DETERMINISTIC default document; the restore only ever touches the
    // client snapshot. If this ever drifts, the hydration probe goes red.
    localStorage.setItem(DRAFT_STORAGE_KEY, encodeDraft(makeDoc(), 1))
    const facade: EditorStoreFacade = createEditorStore()

    renderHook(() => useDraftPersistence(facade))

    expect(facade.store.getSnapshot().document).toEqual(makeDoc()) // client: restored
    expect(facade.store.getServerSnapshot().document).toEqual(
      createDefaultDocument()
    ) // server: still the deterministic default
  })
})

describe("module-scope purity (SSR safety)", () => {
  it("importing the module touches NO localStorage (SSR never reaches storage)", async () => {
    // The hook's only storage access is inside start(), which runs in
    // useEffect (client-only). This pins the MODULE-SCOPE half of that fact:
    // a fresh evaluation of the module must not touch storage.
    const getItemSpy = vi.spyOn(Storage.prototype, "getItem")
    const setItemLocalSpy = vi.spyOn(Storage.prototype, "setItem")
    vi.resetModules()
    await import("./draft-persistence")
    expect(getItemSpy).not.toHaveBeenCalled()
    expect(setItemLocalSpy).not.toHaveBeenCalled()
  })
})
