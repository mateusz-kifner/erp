// @vitest-environment jsdom
// file-io tests (step 6.8, stage S11; §7-S11 "open→edit→download round trip"
// at the unit level — the REAL Chromium bytes are proven in the dev-run).
//
// The factory is React-free (draft-persistence pattern), so most tests drive
// createFileIo directly against a real editor store — no mocked state. The
// download path is exercised for REAL here: the captured Blob's bytes are
// read back through FileReader and asserted (the S8-carried obligation —
// opacity in the actually-downloaded file — and the §2.1.8 d-verbatim pin
// on the download boundary). jsdom facts this file works around (verified
// against the installed jsdom 24.1.1):
//   - NO Blob.prototype.text → the captured Blob is read via FileReader.
//   - NO URL.createObjectURL/revokeObjectURL → assigned per test (the
//     capture point IS the proof); removed in afterEach.
//   - anchor.click() would trigger jsdom's "not implemented: navigation" →
//     HTMLAnchorElement.prototype.click is spied (capture + silence).
// sonner is mocked — the toasts ARE the §4.2 contract.

import { cleanup, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createDefaultStyle,
  createEditorStore,
  IDENTITY_MATRIX,
  type EditorStoreFacade,
} from "../index"
import { toast } from "sonner"

import { createFileIo, skippedElementsMessage, useFileIo } from "./file-io"

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

// ---------------------------------------------------------------------------
// Fixtures + harness
// ---------------------------------------------------------------------------

/** Full-fidelity fixture: opacity import, transform list, path `d`. */
const FIXTURE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
  <rect x="10" y="20" width="100" height="50" fill="#ff0000" fill-opacity="0.5" transform="translate(5, 5)"/>
  <path d="M0 0 C 10 20 30 40 50 60" fill="none" stroke="#123456"/>
</svg>`

/** The §2.1.8 verbatim-d string (odd internal spacing — identity-sensitive). */
const VERBATIM_D = "M0 0 C 10 20 30 40 50 60"

function makeFile(name: string, text: string): File {
  return new File([text], name, { type: "image/svg+xml" })
}

/** Read a Blob back through FileReader (jsdom has no Blob.text — §header). */
function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error("read failed"))
    reader.readAsText(blob)
  })
}

let capturedBlobs: Blob[]
let revokedUrls: string[]
let clickedAnchors: HTMLAnchorElement[]
let anchorInBodyDuringClick: boolean[]

function stubDownloadApi(): void {
  capturedBlobs = []
  revokedUrls = []
  clickedAnchors = []
  anchorInBodyDuringClick = []
  // jsdom ships neither static — plain assignment (spyOn would throw on a
  // missing property); afterEach deletes both.
  URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
    capturedBlobs.push(blob as Blob)
    return `blob:mock-${capturedBlobs.length}`
  })
  URL.revokeObjectURL = vi.fn((url: string) => {
    revokedUrls.push(url)
  })
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clickedAnchors.push(this)
    anchorInBodyDuringClick.push(document.body.contains(this))
  })
}

function unstubDownloadApi(): void {
  const url = URL as unknown as {
    createObjectURL?: unknown
    revokeObjectURL?: unknown
  }
  delete url.createObjectURL
  delete url.revokeObjectURL
}

function setup(facade: EditorStoreFacade = createEditorStore()) {
  return { facade, fileIo: createFileIo(facade) }
}

beforeEach(() => {
  vi.clearAllMocks()
  stubDownloadApi()
})

afterEach(() => {
  cleanup()
  unstubDownloadApi()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// 1. OPEN — parse + reset (§4.2)
// ---------------------------------------------------------------------------

describe("file-io: openFile", () => {
  it("parses a valid SVG and loads it through commands.reset", async () => {
    const { facade, fileIo } = setup()
    // A prior mutation proves reset() cleared the undo stacks (§2.1.4 open).
    facade.commands.dispatch({
      type: "set-canvas-size",
      width: 640,
      height: 480,
    })
    expect(facade.store.getSnapshot().canUndo).toBe(true)

    await fileIo.openFile(makeFile("fixture.svg", FIXTURE_SVG))

    const snap = facade.store.getSnapshot()
    // viewBox wins the canvas resolution (§4.2).
    expect(snap.document.canvas).toEqual({ width: 400, height: 300 })
    expect(snap.document.shapes).toHaveLength(2)
    const rect = snap.document.shapes[0]
    expect(rect).toMatchObject({ kind: "rect" })
    expect(rect?.style.fillOpacity).toBe(0.5)
    expect(rect?.transform).toEqual([1, 0, 0, 1, 5, 5])
    // The §2.1.8 d-verbatim pin AT THE OPEN BOUNDARY.
    expect(snap.document.shapes[1]).toMatchObject({
      kind: "path",
      d: VERBATIM_D,
    })
    // reset() semantics: stacks cleared, selection empty, view reset.
    expect(snap.canUndo).toBe(false)
    expect(snap.canRedo).toBe(false)
    expect(snap.selection).toEqual([])
    expect(toast.error).not.toHaveBeenCalled()
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it("counts skipped elements — the §4.2 warning toast, supported shapes still imported", async () => {
    const { facade, fileIo } = setup()
    const withSkips = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
      <rect x="0" y="0" width="10" height="10"/>
      <text x="0" y="10">hello</text>
      <image href="data:image/png;base64,AAAA"/>
    </svg>`
    await fileIo.openFile(makeFile("skips.svg", withSkips))

    expect(toast.warning).toHaveBeenCalledWith(
      "2 elements skipped (unsupported in v1)"
    )
    expect(toast.error).not.toHaveBeenCalled()
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(1)
  })

  it("singular skip grammar — 1 element, not 1 elements", async () => {
    const { fileIo } = setup()
    const oneSkip = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">
      <rect x="0" y="0" width="10" height="10"/>
      <text x="0" y="10">hello</text>
    </svg>`
    await fileIo.openFile(makeFile("one.svg", oneSkip))
    expect(toast.warning).toHaveBeenCalledWith(
      "1 element skipped (unsupported in v1)"
    )
  })

  it("malformed XML → ONE error toast, the document stays untouched", async () => {
    const { facade, fileIo } = setup()
    facade.commands.dispatch({
      type: "add-shape",
      shape: {
        id: "keep",
        kind: "rect",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
    })
    const before = facade.store.getSnapshot().document

    await fileIo.openFile(makeFile("broken.svg", "<svg><rect></svg>"))

    expect(toast.error).toHaveBeenCalledTimes(1)
    expect(toast.error).toHaveBeenCalledWith("Could not open the SVG file")
    expect(facade.store.getSnapshot().document).toBe(before) // untouched
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it("non-SVG root and no-supported-shapes inputs → error toast, untouched", async () => {
    const { facade, fileIo } = setup()
    await fileIo.openFile(makeFile("page.html", "<html><body>hi</body></html>"))
    await fileIo.openFile(
      makeFile(
        "textonly.svg",
        '<svg xmlns="http://www.w3.org/2000/svg"><text x="0">hi</text></svg>'
      )
    )
    expect(toast.error).toHaveBeenCalledTimes(2)
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
  })

  it("unreadable file → error toast, no crash (FileReader failure path)", async () => {
    const { facade, fileIo } = setup()
    // A FileReader that fires onerror — the read-failure branch (§4.2
    // "document untouched").
    vi.stubGlobal(
      "FileReader",
      class {
        onload: (() => void) | null = null
        onerror: (() => void) | null = null
        result: string | null = null
        error: Error | null = new Error("read failed")
        readAsText(): void {
          queueMicrotask(() => this.onerror?.())
        }
      }
    )
    await fileIo.openFile(makeFile("broken.svg", FIXTURE_SVG))
    expect(toast.error).toHaveBeenCalledWith("Could not open the SVG file")
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
  })

  it("honours the injected DOMParser option (§4.2 seam)", async () => {
    const { facade } = setup()
    const fileIoInjected = createFileIo(facade, {
      DOMParser: class {
        parseFromString(): { documentElement: null } {
          // → parsererror flavor → SvgParseError (§4.2). Structurally a
          // SvgDomParserConstructor — no cast needed (the same proof the
          // browser global gets in parse.test.ts).
          return { documentElement: null }
        }
      },
    })
    await fileIoInjected.openFile(makeFile("x.svg", FIXTURE_SVG))
    expect(toast.error).toHaveBeenCalledWith("Could not open the SVG file")
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
  })
})

// ---------------------------------------------------------------------------
// 2. DOWNLOAD — serializer → Blob → object URL → <a download> (§4.1)
// ---------------------------------------------------------------------------

describe("file-io: download", () => {
  it("downloads the serialized document as drawing.svg by default", async () => {
    const { facade, fileIo } = setup()
    facade.commands.dispatch({
      type: "add-shape",
      shape: {
        id: "s1",
        kind: "rect",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        style: createDefaultStyle(),
        transform: IDENTITY_MATRIX,
      },
    })
    const docBefore = facade.store.getSnapshot().document

    fileIo.download()

    expect(capturedBlobs).toHaveLength(1)
    const text = await blobText(capturedBlobs[0] as Blob)
    expect(text).toContain('<svg xmlns="http://www.w3.org/2000/svg"')
    expect(text).toContain("<rect")
    // §4.1 — plain output, no editor metadata.
    expect(text).not.toContain("data-id")
    expect(text).not.toContain("data-editor")
    expect(clickedAnchors).toHaveLength(1)
    expect(clickedAnchors[0]?.download).toBe("drawing.svg")
    expect(clickedAnchors[0]?.href).toBe("blob:mock-1")
    // The anchor is attached for the click and cleaned up after.
    expect(anchorInBodyDuringClick).toEqual([true])
    expect(document.body.contains(clickedAnchors[0] as Node)).toBe(false)
    expect(revokedUrls).toEqual(["blob:mock-1"])
    // Keep-on-download: the document is untouched (§2.1.4).
    expect(facade.store.getSnapshot().document).toBe(docBefore)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("an opened file names the download <basename>-edited.svg; New-style clear reverts it", async () => {
    const { fileIo } = setup()
    await fileIo.openFile(makeFile("floorplan.svg", FIXTURE_SVG))
    fileIo.download()
    expect(clickedAnchors[0]?.download).toBe("floorplan.svg-edited.svg")

    fileIo.clearSourceName()
    fileIo.download()
    expect(clickedAnchors[1]?.download).toBe("drawing.svg")
  })

  it("S8 obligation — opacity lands in the ACTUAL downloaded bytes (§2.1.6)", async () => {
    const { facade, fileIo } = setup()
    await fileIo.openFile(makeFile("fixture.svg", FIXTURE_SVG))
    // A post-import style edit through the bus (the properties-panel path).
    facade.commands.dispatch({
      type: "set-style",
      ids: ["s2"],
      patch: { strokeOpacity: 0.5 },
    })

    fileIo.download()

    const text = await blobText(capturedBlobs[0] as Blob)
    // The imported fill-opacity AND the bus-edited stroke-opacity are both
    // in the file that would really be handed to the OS.
    expect(text).toContain('fill-opacity="0.5"')
    expect(text).toContain('stroke-opacity="0.5"')
  })

  it("the §2.1.8 pins survive the download boundary: d verbatim + transform", async () => {
    const { fileIo } = setup()
    await fileIo.openFile(makeFile("fixture.svg", FIXTURE_SVG))
    fileIo.download()

    const text = await blobText(capturedBlobs[0] as Blob)
    expect(text).toContain(`d="${VERBATIM_D}"`)
    expect(text).toContain('transform="matrix(1 0 0 1 5 5)"')
    expect(text).toContain('viewBox="0 0 400 300"')
    // Explicit "none" paints (§4.1 — omission would lie).
    expect(text).toContain('fill="none"')
  })

  it("object-URL failure → ONE error toast, no crash", () => {
    const { fileIo } = setup()
    URL.createObjectURL = vi.fn(() => {
      throw new Error("no object URLs here")
    })
    expect(() => fileIo.download()).not.toThrow()
    expect(toast.error).toHaveBeenCalledWith("Could not download the SVG file")
  })
})

// ---------------------------------------------------------------------------
// 3. The message template + the hook
// ---------------------------------------------------------------------------

describe("skippedElementsMessage", () => {
  it("interpolates the §4.2 template with honest grammar", () => {
    expect(skippedElementsMessage(1)).toBe(
      "1 element skipped (unsupported in v1)"
    )
    expect(skippedElementsMessage(7)).toBe(
      "7 elements skipped (unsupported in v1)"
    )
  })
})

describe("useFileIo", () => {
  it("returns ONE stable controller per facade (§3.4 rule 1)", () => {
    const facadeA = createEditorStore()
    const facadeB = createEditorStore()
    const first = renderHook(() => useFileIo(facadeA))
    const same = first.result.current
    first.rerender()
    expect(first.result.current).toBe(same) // stable identity
    const second = renderHook(() => useFileIo(facadeB))
    expect(second.result.current).not.toBe(same) // per-instance, not global
  })
})
