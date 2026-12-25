// file-io.ts — open/download local files (step 6.8, stage S11; design:
// docs/svg-editor-plan.md §4.1 + §4.2 + §7-S11).
//
// The operator's core requirement: local-files-only in, local-files-only
// out — no upload, no server surface (§2 #27; operator decision §10).
//
// OPEN (§4.2): the toolbar's hidden file input hands the File to
//   openFile(), which reads it as text, parses it with the S4 parser
//   (parseSvgDocument + the INJECTED DOMParser — the browser global
//   satisfies the injection surface with no cast, pinned at compile time
//   in parse.test.ts), and loads the result through commands.reset(doc):
//   - the single draft slot is replaced automatically by the persistence
//     writer's document-reference change (S10 handoff note 2 — "open needs
//     NO hook"; pinned by the draft-persistence open-flow test);
//   - a typed SvgParseError (§4.2 — the ONLY escaping error class) or a
//     file-read failure → ONE error toast, the document stays untouched;
//   - a successful import that skipped elements → ONE counted warning
//     toast (§4.2: "N elements skipped (unsupported in v1)", hard-coded
//     English, §10 entry 17).
//
// DOWNLOAD (§4.1): serializeDocument — the single output authority, NOT
//   outerHTML — → Blob(["image/svg+xml"]) → URL.createObjectURL →
//   programmatic <a download> click → revoke. Filename: the opened file's
//   name + "-edited.svg", else "drawing.svg" (§4.1 literal). Download
//   never mutates the document → the autosave writer is untouched
//   (keep-on-download, §2.1.4; pinned by the idle-write test).
//
// NEW (§2 #11 + S10 handoff note 1): the toolbar's New button calls the
//   persistence CONTROLLER's newDocument() (atomic reset + cancel pending
//   write + remove draft key) AND clearSourceName() below, so a download
//   after New is named "drawing.svg" again (§4.1). The button never calls
//   commands.reset() directly.
//
// Recorded S11 judgments (operator asleep — best judgment, undoable; all
// in the commit body):
//   - FileReader instead of file.text(): jsdom 24.1.1 (the app's test
//     env) implements neither Blob.prototype.text nor URL.createObjectURL
//     (verified against the installed jsdom), while FileReader exists in
//     BOTH the browser and jsdom — one code path, tested everywhere.
//   - The object URL is revoked synchronously right after the anchor
//     click (Chromium initiates the download during click()); the S11
//     dev-run verifies the REAL downloaded bytes end-to-end, so a too-
//     early revoke could not slip through.
//   - Skip-count toast = sonner WARNING (partial success: the import
//     worked, some elements did not); read/parse failures and download
//     failures = sonner ERROR. No success toast on open (the canvas
//     visibly changes) and none on download (§5.2: "no confirmation
//     toasts (download is self-evident)").
//   - Pluralization: "1 element skipped…" vs "N elements skipped…" — the
//     §4.2 template reads "N elements skipped (unsupported in v1)"; the
//     singular is the honest interpolation of the same string (recorded).
//   - sourceName stores file.name verbatim (browsers report the basename
//     — File.name never carries a path).
//   - The factory is React-free (draft-persistence pattern): tests drive
//     it directly; the hook is a lazy-ref identity wrapper.
//
// i18n: REMOVED by operator decision — hard-coded English strings, grouped
// as constants at the top of the file (§5.3 convention).
import { useRef } from "react"
import { toast } from "sonner"
import {
  parseSvgDocument,
  serializeDocument,
  type EditorStoreFacade,
  type SvgDomParserConstructor,
  type SvgParseResult,
} from "@bluevoid/svg-editor"

// ---------------------------------------------------------------------------
// User-facing string constants (§5.3 — hard-coded English, i18n removed)
// ---------------------------------------------------------------------------

const SVG_MIME_TYPE = "image/svg+xml"
const OPEN_FAILED_MESSAGE = "Could not open the SVG file"
const DOWNLOAD_FAILED_MESSAGE = "Could not download the SVG file"
const DEFAULT_DOWNLOAD_NAME = "drawing.svg"

// ---------------------------------------------------------------------------
// The controller factory (React-free — the testable unit)
// ---------------------------------------------------------------------------

export interface FileIoController {
  /**
   * Import a local .svg (§4.2): read → parse → commands.reset(doc) →
   * skip-count warning. Never rejects — every failure mode lands as ONE
   * error toast and leaves the document untouched.
   */
  openFile: (file: File) => Promise<void>
  /** Serialize the current document and download it (§4.1). */
  download: () => void
  /**
   * Forget the opened file's name (the New flow calls it alongside the
   * persistence controller's newDocument() — §4.1 naming after New).
   */
  clearSourceName: () => void
}

export interface FileIoOptions {
  /**
   * The injected DOMParser (§4.2). Defaults to the global — the browser's
   * DOMParser (lib.dom type) structurally satisfies SvgDomParserConstructor
   * with no cast (the compile-time proof in parse.test.ts).
   */
  readonly DOMParser?: SvgDomParserConstructor
}

/** FileReader wrapper — the one DOM read path (see the header judgment). */
function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result)
      else reject(new Error("file did not read as text"))
    }
    reader.onerror = () => reject(reader.error ?? new Error("file read failed"))
    reader.readAsText(file)
  })
}

/** The §4.2 counted-skip message — the singular/plural interpolation. */
export function skippedElementsMessage(count: number): string {
  return count === 1
    ? "1 element skipped (unsupported in v1)"
    : `${count} elements skipped (unsupported in v1)`
}

export function createFileIo(
  facade: EditorStoreFacade,
  options: FileIoOptions = {}
): FileIoController {
  // The opened file's name (basename) — the §4.1 download naming fuel.
  let sourceName: string | null = null

  async function openFile(file: File): Promise<void> {
    let text: string
    try {
      text = await readFileAsText(file)
    } catch {
      // Unreadable file → one error toast; the document stays untouched.
      toast.error(OPEN_FAILED_MESSAGE)
      return
    }

    let parsed: SvgParseResult
    try {
      parsed = parseSvgDocument(text, {
        DOMParser: options.DOMParser ?? DOMParser,
      })
    } catch {
      // The typed SvgParseError (§4.2) or a hostile parser — the same
      // user-facing outcome either way: ONE error toast, nothing imported.
      toast.error(OPEN_FAILED_MESSAGE)
      return
    }

    sourceName = file.name
    // "Open file" replaces the document — and with it the single draft
    // slot (the writer's document-reference change; S10 handoff note 2).
    // reset() also clears both undo stacks + the selection + the view
    // (§2.1.1 — a stale zoom on a different file is worse than a reset).
    facade.commands.reset(parsed.document)

    // The honest-skip record (§4.2): the parser counts what it did NOT
    // import; the toast keeps the import honest about its own limits.
    if (parsed.skipped.count > 0) {
      toast.warning(skippedElementsMessage(parsed.skipped.count))
    }
  }

  function download(): void {
    try {
      // The serializer is the single output authority (§4.1) — the live
      // canvas (svg.js extras + overlay chrome) never touches the file.
      const svg = serializeDocument(facade.store.getSnapshot().document)
      const blob = new Blob([svg], { type: SVG_MIME_TYPE })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = url
      anchor.download =
        sourceName === null ? DEFAULT_DOWNLOAD_NAME : `${sourceName}-edited.svg`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch {
      toast.error(DOWNLOAD_FAILED_MESSAGE)
    }
  }

  function clearSourceName(): void {
    sourceName = null
  }

  return { openFile, download, clearSourceName }
}

// ---------------------------------------------------------------------------
// The hook — the page owner's mount point (useDraftPersistence pattern)
// ---------------------------------------------------------------------------

/**
 * One controller per facade (per editor instance — §3.4 rule 1), stable
 * identity across renders. No effect: file I/O is purely event-driven
 * (nothing to subscribe to, nothing to restore).
 */
export function useFileIo(facade: EditorStoreFacade): FileIoController {
  const controllerRef = useRef<FileIoController | null>(null)
  if (controllerRef.current === null) {
    controllerRef.current = createFileIo(facade)
  }
  return controllerRef.current
}
