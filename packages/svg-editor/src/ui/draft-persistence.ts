// draft-persistence.ts — the autosave writer + client-only restore effect
// (step 6.8, stage S10; design: docs/svg-editor-plan.md §2.1.4 + §7-S10).
//
// This is the BROWSER-API half of persistence (the plan's split: "The writer
// lives in apps/web because localStorage is a browser API — the core package
// keeps its zero-DOM purity; only the pure encode/decode/migrate live in the
// core"). PC33 moved this file into the package's UI layer (src/ui) — the
// SPLIT survives the move: the pure half stays out of the browser APIs. The
// envelope itself — encode/decode/migration/discard rules — is the pure core
// module ../persistence.ts; everything here only moves strings between
// localStorage and the store.
//
// SEMANTICS (adjudicated, §2.1.4 + §10 entry 16(b) — verbatim spec):
//   - WHAT: the model JSON in the versioned envelope under the single key
//     DRAFT_STORAGE_KEY (core). Not SVG text — lossless, no re-parse.
//   - WHEN: debounced 500 ms after any DOCUMENT-mutating commit —
//     selection/tool/view changes are excluded by comparing `state.document`
//     REFERENCES (the renderer's lastDoc pattern, renderer.ts — S9 handoff
//     note 2). One write per burst of commits (trailing debounce).
//   - FAILURE: setItem inside try/catch; quota/serialization failure → ONE
//     sonner toast ("Could not save the draft"), no crash loop.
//   - RESTORE: client-only effect on mount — decodeDraft(localStorage.getItem)
//     → commands.reset(doc) + "Draft restored" toast. The pinned server
//     snapshot stays the deterministic default document (§1.2/§3.4 — SSR
//     markup NEVER depends on localStorage; getServerSnapshot parity, the
//     S5 hook contract, is re-pinned by the tests + the S10 hydration probe).
//   - CLEAR ON NEW: `newDocument()` — reset + cancel the write the reset
//     schedules + remove the key. This is the signal S9's handoff note 3
//     asked for: the bus's single `reset()` funnel gives a subscriber no
//     "new canvas" signal, so the persistence CONTROLLER owns the New flow
//     atomically (no core change, no order-sensitive contract on S11's
//     button — one call does clear + reset). S11's toolbar "New" button
//     calls controller.newDocument() INSTEAD OF commands.reset().
//   - REPLACE ON OPEN: falls out of the writer — S11's open flow loads the
//     imported document through commands.reset(doc); the document-reference
//     change schedules the debounced write, replacing the single draft slot
//     ("last edited state", not per-file — §2.1.4). No open-side hook needed.
//   - KEEP ON DOWNLOAD: download never mutates the document → the writer is
//     untouched (§2.1.4). Pinned by a test (no idle writes).
//   - NO beforeunload dirty-warning — adjudicated MOOT with autosave
//     (§2.1.4); none added. The unmount FLUSH below is component lifecycle
//     (in-app navigation must not lose a committed-but-unwritten edit —
//     that is what makes "the draft always equals the last committed
//     document" true), not an unload handler; tab close stays bounded by
//     the debounce window exactly as the adjudication records.
//
// Recorded S10 judgments (operator asleep — best judgment, undoable; all in
// the commit bodies):
//   - The factory (createDraftPersistence) is React-free; the hook is a thin
//     effect wrapper. Tests drive the factory directly (no render) plus the
//     hook's mount/unmount wiring.
//   - Restore CANCELS the write its own reset() schedules: the draft on disk
//     already IS the restored document — re-writing would churn savedAt for
//     nothing (the plan's restore flow says reset + toast, not reset + save).
//   - A throwing localStorage (privacy mode / disabled storage) is caught at
//     every touchpoint (getItem/removeItem/setItem): persistence degrades to
//     "no draft", never to a crash. Fail-safe, same rule as the core.
//   - The writer is a SUBSCRIBER beside the panels, not a fourth source of
//     state (S9 handoff note 4): it reads the snapshot and writes strings;
//     no slice the panels read is touched.
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top (§5.3 convention).
import { useEffect, useMemo, useRef } from "react"
import { toast } from "sonner"
import {
  DRAFT_STORAGE_KEY,
  decodeDraft,
  encodeDraft,
  type EditorDocument,
  type EditorStoreFacade,
} from "../index"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

const DRAFT_RESTORED_MESSAGE = "Draft restored"
const DRAFT_SAVE_FAILED_MESSAGE = "Could not save the draft"

/** The §2.1.4 debounce window (recorded: 500 ms). */
const DRAFT_AUTOSAVE_DEBOUNCE_MS = 500

// ---------------------------------------------------------------------------
// The writer factory (React-free — the testable unit)
// ---------------------------------------------------------------------------

export interface DraftPersistence {
  /**
   * Subscribe + run the client-only restore. Returns the dispose function
   * (unsubscribe; flush any pending write — unmount must not lose a
   * committed edit). Call from a client-only effect (useEffect).
   */
  start: () => () => void
  /**
   * The clear-on-new flow (§2.1.4 + S9 handoff note 3): fresh default
   * document AND no draft left behind. The single signal S11's "New"
   * button needs — atomic, order-safe, no core change.
   */
  newDocument: () => void
}

export function createDraftPersistence(
  facade: EditorStoreFacade
): DraftPersistence {
  // The document reference the writer last saw — the discriminator for
  // "document-mutating commit" vs selection/tool/view noise (§2.1.4; the
  // renderer's lastDoc precedent, S9 handoff note 2).
  let lastDoc: EditorDocument = facade.store.getSnapshot().document
  let pending: ReturnType<typeof setTimeout> | null = null

  function writeNow(doc: EditorDocument): void {
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, encodeDraft(doc))
    } catch {
      // Quota / serialization failure → one toast, no crash loop (§2.1.4).
      toast.error(DRAFT_SAVE_FAILED_MESSAGE)
    }
  }

  function scheduleWrite(): void {
    if (pending !== null) clearTimeout(pending)
    pending = setTimeout(() => {
      pending = null
      writeNow(facade.store.getSnapshot().document)
    }, DRAFT_AUTOSAVE_DEBOUNCE_MS)
  }

  function cancelPendingWrite(): void {
    if (pending !== null) {
      clearTimeout(pending)
      pending = null
    }
  }

  function removeDraftKey(): void {
    try {
      localStorage.removeItem(DRAFT_STORAGE_KEY)
    } catch {
      // Fail-safe: nothing to do — a storage that throws has no draft to clear.
    }
  }

  function onStoreChange(): void {
    const doc = facade.store.getSnapshot().document
    if (doc === lastDoc) return // selection/tool/view commit — NOT document-mutating
    lastDoc = doc
    scheduleWrite()
  }

  function start(): () => void {
    const unsubscribe = facade.store.subscribe(onStoreChange)

    // -- client-only restore (§2.1.4): effects run client-side only, so SSR
    //    markup never depends on localStorage. The pinned server snapshot
    //    stays the deterministic default document (S5 contract). --
    let restored = false
    try {
      const decoded = decodeDraft(localStorage.getItem(DRAFT_STORAGE_KEY))
      if (decoded !== null) {
        facade.commands.reset(decoded.doc)
        // The restore's reset() just committed a document change and the
        // subscriber above scheduled a write — cancel it: the draft on disk
        // already IS this document (recorded judgment above).
        cancelPendingWrite()
        restored = true
      }
    } catch {
      // localStorage unavailable (privacy mode etc.) → no draft, no crash.
    }
    if (restored) {
      // Deferral (verified in Chromium, dev-run): the toast fires inside the
      // page's mount effect, which runs BEFORE the parent layout's <Toaster/>
      // (routes/erp.tsx) has committed its subscription — a synchronous
      // toast.success lands in a store nothing listens to yet and sonner
      // renders nothing (it emits its <section> only when the toast list is
      // non-empty at render time). setTimeout(0) lands it after the commit.
      //
      // Dev-only quirk (verified, benign): TanStack Start's default client
      // entry wraps the app in <StrictMode>, and react-dom's DEV build
      // double-invokes effects (start → dispose → start), so TWO "Draft
      // restored" toasts appear in dev. Production builds ignore StrictMode
      // effect-doubling; the same phenomenon was recorded for the auth flow
      // at stage 6.2 (VerifyRequestPage). Final state is identical either
      // way: one restored document, one draft slot.
      setTimeout(() => toast.success(DRAFT_RESTORED_MESSAGE), 0)
    }

    return () => {
      unsubscribe()
      // Flush-on-unmount (recorded S10 judgment): a pending debounced write
      // lands NOW, so in-app navigation never loses a committed edit — the
      // §2.1.4 adjudication's "the draft always equals the last committed
      // document" holds for route changes. NOT a beforeunload handler (the
      // adjudicated-moot dirty warning stays absent); tab close remains
      // bounded by the debounce window, exactly as §2.1.4 records.
      if (pending !== null) {
        cancelPendingWrite()
        writeNow(facade.store.getSnapshot().document)
      }
    }
  }

  function newDocument(): void {
    // Order matters and is internal to this one call (the S9-gap answer):
    // 1. reset() → the subscriber schedules a write of the fresh default doc;
    // 2. cancel it — a new document is a DELIBERATE act and must leave no
    //    draft behind (§2.1.4: restoring the old draft onto it would be wrong);
    // 3. remove the key (idempotent — belt for the cancel's braces).
    facade.commands.reset()
    cancelPendingWrite()
    removeDraftKey()
  }

  return { start, newDocument }
}

// ---------------------------------------------------------------------------
// The hook — the page owner's mount point (S9 handoff note 1: SvgEditorPage,
// never a new store, never a module singleton)
// ---------------------------------------------------------------------------

/** What the hook hands the page (and, from S11 on, its New button). */
export interface DraftPersistenceController {
  /** Clear-on-new: fresh document + no draft. The signal S11 wires to "New". */
  newDocument: () => void
}

export function useDraftPersistence(
  facade: EditorStoreFacade
): DraftPersistenceController {
  // One writer per facade (per editor instance — §3.4 rule 1); stable
  // identity across renders so the effect wires exactly once.
  const persistenceRef = useRef<DraftPersistence | null>(null)
  if (persistenceRef.current === null) {
    persistenceRef.current = createDraftPersistence(facade)
  }
  const persistence = persistenceRef.current

  // Client-only: start() runs in the effect — SSR never reaches localStorage.
  useEffect(() => persistence.start(), [persistence])

  return useMemo<DraftPersistenceController>(
    () => ({ newDocument: () => persistence.newDocument() }),
    [persistence]
  )
}
