// @vitest-environment jsdom
// Toolbar tests (step 6.8, stage S7 — the §7-S7 "toolbar reflects
// registry.list() + switching tools changes activeToolId through the store"
// proof, plus the S3 handoff fallback and the view-cluster toggles).
//
// Every assertion drives the REAL editor store through the REAL bus — no
// mocked state (the S5/S6 test discipline).
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  createDefaultStyle,
  createDefaultToolRegistry,
  createEditorStore,
  IDENTITY_MATRIX,
  RECT_TOOL_ID,
  type ToolRegistry,
} from "../index"

import { Toolbar } from "./Toolbar"

afterEach(() => {
  cleanup()
})

const buttonOf = (
  container: HTMLElement,
  ariaLabel: string
): HTMLButtonElement => {
  const b = container.querySelector(`button[aria-label="${ariaLabel}"]`)
  if (b === null) throw new Error(`button not found: ${ariaLabel}`)
  return b as HTMLButtonElement
}

function setup(registry: ToolRegistry = createDefaultToolRegistry()) {
  const facade = createEditorStore()
  // S11 file-cluster handlers (required props — the page wires the
  // persistence controller + file-io).
  const onNew = vi.fn()
  const onOpenFile = vi.fn()
  const onDownload = vi.fn()
  const utils = render(
    <Toolbar
      facade={facade}
      registry={registry}
      onNew={onNew}
      onOpenFile={onOpenFile}
      onDownload={onDownload}
    />
  )
  return {
    facade,
    registry,
    onNew,
    onOpenFile,
    onDownload,
    container: utils.container,
  }
}

function rectShape(id: string) {
  return {
    id,
    kind: "rect" as const,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  }
}

// ---------------------------------------------------------------------------
// 1. The tool list comes from the registry (§3.5 / §5.2 — the extensibility
//    seam visible in the UI)
// ---------------------------------------------------------------------------

describe("Toolbar: registry-driven tool list", () => {
  it("renders one button per registered tool, in registry order", () => {
    const { registry, container } = setup()
    const buttons = container.querySelectorAll("[role=toolbar] button")
    // 4 tools + undo + redo + grid + snap + new + open + download (S11).
    expect(buttons.length).toBe(registry.list().length + 7)
    const names = [...buttons]
      .slice(0, registry.list().length)
      .map((b) => b.getAttribute("aria-label"))
    expect(names).toEqual(registry.list().map((t) => t.name))
    expect(names).toEqual(["Select", "Rectangle", "Ellipse", "Line"])
  })

  it("a plugin-registered tool shows up with ZERO toolbar changes", () => {
    const registry = createDefaultToolRegistry()
    registry.register({ id: "stamp", name: "Stamp", cursor: "copy" })
    const { container } = setup(registry)
    expect(buttonOf(container, "Stamp").getAttribute("aria-label")).toBe(
      "Stamp"
    )
    expect(container.querySelectorAll("[role=toolbar] button").length).toBe(
      registry.list().length + 7
    )
  })
})

// ---------------------------------------------------------------------------
// 2. Tool switching flows through the store (the §7-S7 proof item)
// ---------------------------------------------------------------------------

describe("Toolbar: tool switching", () => {
  it("click sets activeToolId through the bus; aria-pressed follows", () => {
    const { facade, container } = setup()
    expect(buttonOf(container, "Select").getAttribute("aria-pressed")).toBe(
      "true"
    )
    act(() => {
      buttonOf(container, "Rectangle").click()
    })
    expect(facade.store.getSnapshot().activeToolId).toBe(RECT_TOOL_ID)
    expect(buttonOf(container, "Rectangle").getAttribute("aria-pressed")).toBe(
      "true"
    )
    expect(buttonOf(container, "Select").getAttribute("aria-pressed")).toBe(
      "false"
    )
  })

  it("a dead activeToolId on mount normalizes to the first tool (S3 fallback)", () => {
    // S3 handoff: "activeToolId may name a tool that was unregistered at
    // runtime — the toolbar/host needs a fallback (keep selection or the
    // first registered tool; the store does not defend this by design)".
    // The host effect picks "the first registered tool" when the named one
    // is gone at mount (or when a switch names a dead id).
    const registry = createDefaultToolRegistry()
    const facade = createEditorStore()
    facade.commands.setTool("ghost-tool")
    const { container } = render(
      <Toolbar
        facade={facade}
        registry={registry}
        onNew={() => {}}
        onOpenFile={() => {}}
        onDownload={() => {}}
      />
    )
    expect(facade.store.getSnapshot().activeToolId).toBe("select")
    expect(buttonOf(container, "Select").getAttribute("aria-pressed")).toBe(
      "true"
    )
  })

  it("does NOT normalize while the named tool is still registered", () => {
    const registry = createDefaultToolRegistry()
    registry.register({ id: "stamp", name: "Stamp", cursor: "copy" })
    const facade = createEditorStore()
    facade.commands.setTool("stamp")
    const { container } = render(
      <Toolbar
        facade={facade}
        registry={registry}
        onNew={() => {}}
        onOpenFile={() => {}}
        onDownload={() => {}}
      />
    )
    expect(facade.store.getSnapshot().activeToolId).toBe("stamp")
    expect(buttonOf(container, "Stamp").getAttribute("aria-pressed")).toBe(
      "true"
    )
  })
})

// ---------------------------------------------------------------------------
// 3. Undo / redo (canUndo / canRedo ride in the snapshot — S1 bus)
// ---------------------------------------------------------------------------

describe("Toolbar: undo / redo", () => {
  it("disabled until a document mutation; clicks move the document", () => {
    const { facade, container } = setup()
    const undo = buttonOf(container, "Undo")
    const redo = buttonOf(container, "Redo")
    expect(undo.disabled).toBe(true)
    expect(redo.disabled).toBe(true)

    act(() => {
      facade.commands.dispatch({ type: "add-shape", shape: rectShape("r1") })
    })
    expect(undo.disabled).toBe(false)
    expect(redo.disabled).toBe(true)

    act(() => {
      undo.click()
    })
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(0)
    expect(undo.disabled).toBe(true)
    expect(redo.disabled).toBe(false)

    act(() => {
      redo.click()
    })
    expect(facade.store.getSnapshot().document.shapes).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// 4. The view cluster: grid + snap toggles (§2.1.2)
// ---------------------------------------------------------------------------

describe("Toolbar: grid / snap toggles", () => {
  it("reflect view state and flip it through setView (not undoable)", () => {
    const { facade, container } = setup()
    const grid = buttonOf(container, "Grid")
    const snap = buttonOf(container, "Snapping")
    // model.ts createDefaultView: showGrid false, snapEnabled TRUE.
    expect(grid.getAttribute("aria-pressed")).toBe("false")
    expect(snap.getAttribute("aria-pressed")).toBe("true")

    act(() => {
      grid.click()
    })
    expect(facade.store.getSnapshot().view.showGrid).toBe(true)
    expect(grid.getAttribute("aria-pressed")).toBe("true")

    act(() => {
      snap.click()
    })
    expect(facade.store.getSnapshot().view.snapEnabled).toBe(false)
    expect(snap.getAttribute("aria-pressed")).toBe("false")

    // View changes never touch the undo stacks (§2.1.1).
    expect(buttonOf(container, "Undo").disabled).toBe(true)

    act(() => {
      grid.click()
    })
    expect(facade.store.getSnapshot().view.showGrid).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// 5. The file cluster (S11 — §5.2 [new][open][download]; the handlers are
//    wired by the page: persistence controller + file-io)
// ---------------------------------------------------------------------------

describe("Toolbar: file cluster (S11)", () => {
  it("renders New / Open / Download with accessible names + the hidden file input", () => {
    const { container } = setup()
    const fileInput =
      container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput).not.toBeNull()
    // §4.2 local-files-only: the input is the browser seam, NOT the
    // accessible control — out of the tab order and the a11y tree.
    expect(fileInput?.getAttribute("accept")).toBe(".svg,image/svg+xml")
    expect(fileInput?.getAttribute("aria-hidden")).toBe("true")
    expect(fileInput?.tabIndex).toBe(-1)
    expect(buttonOf(container, "New")).not.toBeNull()
    expect(buttonOf(container, "Open")).not.toBeNull()
    expect(buttonOf(container, "Download")).not.toBeNull()
  })

  it("New calls onNew; Download calls onDownload", () => {
    const { container, onNew, onDownload } = setup()
    act(() => {
      buttonOf(container, "New").click()
    })
    expect(onNew).toHaveBeenCalledTimes(1)
    act(() => {
      buttonOf(container, "Download").click()
    })
    expect(onDownload).toHaveBeenCalledTimes(1)
  })

  it("Open clicks the hidden file input (the button IS the control)", () => {
    const { container } = setup()
    const fileInput = container.querySelector<HTMLInputElement>(
      'input[type="file"]'
    ) as HTMLInputElement
    const clickSpy = vi.spyOn(fileInput, "click").mockImplementation(() => {})
    act(() => {
      buttonOf(container, "Open").click()
    })
    expect(clickSpy).toHaveBeenCalledTimes(1)
  })

  it("a picked file reaches onOpenFile; an empty selection does not", () => {
    const { container, onOpenFile } = setup()
    const fileInput = container.querySelector<HTMLInputElement>(
      'input[type="file"]'
    ) as HTMLInputElement

    // jsdom ships no way to build a FileList for a live input — the
    // files property is defined for the change event (recorded recipe).
    const file = new File(["<svg/>"], "picked.svg", {
      type: "image/svg+xml",
    })
    Object.defineProperty(fileInput, "files", {
      value: [file],
      configurable: true,
    })
    act(() => {
      fireEvent.change(fileInput)
    })
    expect(onOpenFile).toHaveBeenCalledTimes(1)
    expect(onOpenFile).toHaveBeenCalledWith(file)

    // A change with no file (the cancelled-picker shape) is ignored.
    Object.defineProperty(fileInput, "files", {
      value: [],
      configurable: true,
    })
    act(() => {
      fireEvent.change(fileInput)
    })
    expect(onOpenFile).toHaveBeenCalledTimes(1)
  })
})
