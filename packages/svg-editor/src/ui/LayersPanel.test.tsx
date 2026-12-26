// @vitest-environment jsdom
// LayersPanel tests (step 6.8, stage S9 — the §7-S9 proof at component
// level): the list renders in REVERSE DOCUMENT ORDER (top-first, §2.1.5),
// click/shift-click select through the ONE selection slice BOTH ways
// (panel → canvas and canvas → panel), the four z-order buttons dispatch the
// matching `reorder-shapes` action with the bus's undo semantics (one entry
// per action, boundary no-ops skip the stack, undo restores the order), the
// multi-select interplay applies to all selected ids, and the row's z-order
// buttons are keyboard-reachable.
//
// Every store is SEEDED with its shapes (`createEditorStore(doc)`) so the
// undo stacks start empty — the stack assertions below measure the panel's
// own entries and nothing else. The pure reducer's own matrix (all four
// actions × single/multi ids, no-op stack skip) is pinned in the core
// (packages/svg-editor, S1) — these tests pin the UI wiring over it.
import { act, cleanup, fireEvent, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import {
  createDefaultDocument,
  createDefaultStyle,
  createEditorStore,
  IDENTITY_MATRIX,
  type EditorStoreFacade,
  type RectShape,
  type Shape,
} from "../index"

import { LayersPanel } from "./LayersPanel"

afterEach(() => {
  cleanup()
})

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function rectShape(id: string): RectShape {
  return {
    id,
    kind: "rect",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  }
}

const KIND_FIXTURES: Record<Shape["kind"], Shape> = {
  rect: rectShape("s1"),
  ellipse: {
    id: "s2",
    kind: "ellipse",
    cx: 0,
    cy: 0,
    rx: 5,
    ry: 5,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  },
  line: {
    id: "s3",
    kind: "line",
    x1: 0,
    y1: 0,
    x2: 10,
    y2: 10,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  },
  path: {
    id: "s4",
    kind: "path",
    d: "M0 0 L10 10",
    fillRule: "nonzero",
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  },
  polyline: {
    id: "s5",
    kind: "polyline",
    points: [
      [0, 0],
      [5, 5],
    ],
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  },
  polygon: {
    id: "s6",
    kind: "polygon",
    points: [
      [0, 0],
      [5, 0],
      [5, 5],
    ],
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
  },
}

/** A store SEEDED with shapes — empty undo stacks (see the header note). */
function storeWithShapes(...shapes: Shape[]): EditorStoreFacade {
  return createEditorStore({ ...createDefaultDocument(), shapes })
}

function setup(facade: EditorStoreFacade = storeWithShapes()) {
  const utils = render(<LayersPanel facade={facade} />)
  return { facade, utils }
}

/** The rendered rows, top-first, as their shape ids. */
function rowIds(utils: ReturnType<typeof setup>["utils"]): (string | null)[] {
  return [...utils.container.querySelectorAll("[data-layer-id]")].map((el) =>
    el.getAttribute("data-layer-id")
  )
}

const rowOf = (
  utils: ReturnType<typeof setup>["utils"],
  id: string
): HTMLElement | null =>
  utils.container.querySelector<HTMLElement>(`[data-layer-id="${id}"]`)

const orderOf = (facade: EditorStoreFacade): string[] =>
  facade.store.getSnapshot().document.shapes.map((s) => s.id)

const selectionOf = (facade: EditorStoreFacade): readonly string[] =>
  facade.store.getSnapshot().selection

/** The row's z-order button by accessible name (the plan's strings). */
function zButton(
  utils: ReturnType<typeof setup>["utils"],
  id: string,
  label: string
): HTMLButtonElement {
  const button = rowOf(utils, id)?.querySelector<HTMLButtonElement>(
    `button[aria-label="${label}"]`
  )
  if (button === null || button === undefined) {
    throw new Error(`no "${label}" button on row ${id}`)
  }
  return button
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

describe("LayersPanel: list rendering", () => {
  it("shows the empty hint on an empty document", () => {
    const { utils } = setup()
    expect(utils.container.textContent).toContain("No shapes yet")
    expect(utils.container.querySelector('[role="listbox"]')).toBeNull()
  })

  it("renders rows in REVERSE document order — top-first (§2.1.5)", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"), rectShape("C"))
    )

    expect(orderOf(facade)).toEqual(["A", "B", "C"]) // A bottom, C top
    expect(rowIds(utils)).toEqual(["C", "B", "A"]) // panel is top-first
  })

  it("renders the six kind names + one row per shape", () => {
    const { utils } = setup(
      storeWithShapes(
        KIND_FIXTURES.rect,
        KIND_FIXTURES.ellipse,
        KIND_FIXTURES.line,
        KIND_FIXTURES.path,
        KIND_FIXTURES.polyline,
        KIND_FIXTURES.polygon
      )
    )

    expect(rowIds(utils)).toHaveLength(6)
    for (const name of [
      "Rectangle",
      "Ellipse",
      "Line",
      "Path",
      "Polyline",
      "Polygon",
    ]) {
      expect(utils.container.textContent).toContain(name)
    }
  })

  it("re-renders from the store when the document changes (bridge)", () => {
    const facade = storeWithShapes(rectShape("A"), rectShape("B"))
    const { utils } = setup(facade)
    expect(rowIds(utils)).toEqual(["B", "A"])

    // A is already at the bottom → boundary no-op: nothing changes.
    act(() => {
      facade.commands.dispatch({
        type: "reorder-shapes",
        action: "to-back",
        ids: ["A"],
      })
    })
    expect(rowIds(utils)).toEqual(["B", "A"])

    act(() => {
      facade.commands.dispatch({ type: "delete-shapes", ids: ["B"] })
    })
    expect(rowIds(utils)).toEqual(["A"])
  })
})

// ---------------------------------------------------------------------------
// Two-way selection (§2.1.5 / §2.1.3)
// ---------------------------------------------------------------------------

describe("LayersPanel: two-way selection", () => {
  it("clicking a row selects ONLY that shape through the bus", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"))
    )
    act(() => facade.commands.select(["A", "B"]))

    act(() => {
      fireEvent.click(rowOf(utils, "B") as HTMLElement)
    })

    expect(selectionOf(facade)).toEqual(["B"])
    expect(rowOf(utils, "B")?.getAttribute("aria-selected")).toBe("true")
    expect(rowOf(utils, "A")?.getAttribute("aria-selected")).toBe("false")
  })

  it("shift-clicking a row toggles it in the selection (§2.1.3)", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"))
    )
    act(() => facade.commands.select(["A"]))

    act(() => {
      fireEvent.click(rowOf(utils, "A") as HTMLElement, { shiftKey: true })
    })
    expect(selectionOf(facade)).toEqual([]) // toggled OFF

    act(() => {
      fireEvent.click(rowOf(utils, "B") as HTMLElement, { shiftKey: true })
    })
    expect(selectionOf(facade)).toEqual(["B"]) // toggled ON
  })

  it("selection arriving from the CANVAS marks the row (panel ← canvas)", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"))
    )

    act(() => facade.commands.select(["B"]))
    expect(rowOf(utils, "B")?.getAttribute("aria-selected")).toBe("true")
    expect(rowOf(utils, "A")?.getAttribute("aria-selected")).toBe("false")

    act(() => facade.commands.select(["A", "B"]))
    expect(rowOf(utils, "A")?.getAttribute("aria-selected")).toBe("true")
  })

  it("Enter and Space on a focused row select it (keyboard path)", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"))
    )
    const row = rowOf(utils, "A") as HTMLElement

    act(() => {
      fireEvent.keyDown(row, { key: "Enter" })
    })
    expect(selectionOf(facade)).toEqual(["A"])

    act(() => {
      fireEvent.keyDown(row, { key: " " })
    })
    expect(selectionOf(facade)).toEqual(["A"]) // plain select is idempotent

    act(() => {
      fireEvent.keyDown(row, { key: "Enter", shiftKey: true })
    })
    expect(selectionOf(facade)).toEqual([]) // shift+Enter toggles
  })

  it("scrolls the selected row into view when the selection arrives", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"), rectShape("C"))
    )

    const calls: string[] = []
    const proto = window.HTMLElement.prototype
    const original = proto.scrollIntoView
    proto.scrollIntoView = function scrollIntoView(
      this: HTMLElement,
      arg?: boolean | ScrollIntoViewOptions
    ): void {
      const block =
        typeof arg === "object" && arg !== null ? arg.block : undefined
      calls.push(
        `${this.getAttribute("data-layer-id") ?? "?"}:${String(block)}`
      )
    }
    try {
      act(() => facade.commands.select(["C"]))
    } finally {
      proto.scrollIntoView = original
    }
    // C renders FIRST (top-first) — the effect targets selection[0].
    expect(calls).toEqual(["C:nearest"])
    expect(rowIds(utils)).toEqual(["C", "B", "A"])
  })
})

// ---------------------------------------------------------------------------
// Z-order buttons (§2.1.5)
// ---------------------------------------------------------------------------

describe("LayersPanel: z-order buttons", () => {
  it("each of the four buttons dispatches its own reorder action", () => {
    const cases: readonly {
      label: string
      rowId: string
      expected: string[]
    }[] = [
      { label: "Bring forward", rowId: "A", expected: ["B", "A", "C"] },
      { label: "Send backward", rowId: "C", expected: ["A", "C", "B"] },
      { label: "Bring to front", rowId: "A", expected: ["B", "C", "A"] },
      { label: "Send to back", rowId: "C", expected: ["C", "A", "B"] },
    ]

    for (const testCase of cases) {
      const { facade, utils } = setup(
        storeWithShapes(rectShape("A"), rectShape("B"), rectShape("C"))
      )

      act(() => {
        zButton(utils, testCase.rowId, testCase.label).click()
      })

      expect(orderOf(facade), testCase.label).toEqual(testCase.expected)
      // The list re-renders from the new document order.
      expect(rowIds(utils), testCase.label).toEqual(
        [...testCase.expected].reverse()
      )
      cleanup()
    }
  })

  it("ONE undo entry per action — undo restores the order", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"), rectShape("C"))
    )
    expect(facade.store.getSnapshot().canUndo).toBe(false)

    act(() => {
      zButton(utils, "A", "Bring to front").click()
    })
    expect(orderOf(facade)).toEqual(["B", "C", "A"])
    expect(facade.store.getSnapshot().canUndo).toBe(true)

    act(() => {
      facade.commands.undo()
    })
    expect(orderOf(facade)).toEqual(["A", "B", "C"])
    // Exactly ONE entry was pushed: the stack is empty again.
    expect(facade.store.getSnapshot().canUndo).toBe(false)
    expect(facade.store.getSnapshot().canRedo).toBe(true)

    act(() => {
      facade.commands.redo()
    })
    expect(orderOf(facade)).toEqual(["B", "C", "A"])
  })

  it("a boundary no-op pushes NOTHING (canUndo stays false)", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"), rectShape("C"))
    )

    act(() => {
      zButton(utils, "C", "Bring to front").click() // already topmost
    })
    expect(orderOf(facade)).toEqual(["A", "B", "C"])
    expect(facade.store.getSnapshot().canUndo).toBe(false)
    expect(facade.store.getSnapshot().canRedo).toBe(false)
  })

  it("multi-select: the action applies to ALL selected ids (§2.1.5)", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"), rectShape("C"))
    )
    act(() => facade.commands.select(["A", "C"])) // non-contiguous pair

    act(() => {
      zButton(utils, "A", "Send to back").click()
    })
    // Both move, their relative order preserved (A stays above C).
    expect(orderOf(facade)).toEqual(["A", "C", "B"])
    // The row click did NOT replace the selection (buttons stop propagation).
    expect(selectionOf(facade)).toEqual(["A", "C"])
  })

  it("an unselected row's button reorders just that row (selection kept)", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"), rectShape("C"))
    )
    act(() => facade.commands.select(["A"]))

    act(() => {
      zButton(utils, "C", "Send to back").click()
    })
    expect(orderOf(facade)).toEqual(["C", "A", "B"])
    // No hidden selection mutation: the click did not touch the selection.
    expect(selectionOf(facade)).toEqual(["A"])
  })
})

// ---------------------------------------------------------------------------
// Keyboard reachability (§5.4 / §2.1.5)
// ---------------------------------------------------------------------------

describe("LayersPanel: keyboard access", () => {
  it("the row's z-order buttons are focusable and dispatch on activation", () => {
    const { facade, utils } = setup(
      storeWithShapes(rectShape("A"), rectShape("B"), rectShape("C"))
    )

    const button = zButton(utils, "B", "Bring forward")
    expect(button.getAttribute("aria-label")).toBe("Bring forward")
    // Focusable: opacity-hidden, but in the tab order and the a11y tree.
    act(() => {
      button.focus()
    })
    expect(document.activeElement).toBe(button)

    act(() => {
      button.click()
    })
    expect(orderOf(facade)).toEqual(["A", "C", "B"])
  })

  it("every row carries the four z-order buttons with the plan's names", () => {
    const { utils } = setup(storeWithShapes(rectShape("A"), rectShape("B")))
    const labels = [
      "Bring to front",
      "Bring forward",
      "Send backward",
      "Send to back",
    ]
    for (const id of ["A", "B"]) {
      const buttons = [...(rowOf(utils, id)?.querySelectorAll("button") ?? [])]
      expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual(labels)
    }
  })
})
