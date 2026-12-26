// @vitest-environment jsdom
// CanvasContextMenu tests (TODO 6.14d) — the menu against a REAL store:
// every item's behavior through the command bus (one undo entry each),
// the clipboard section, and the transform section's exact matrices.
// Behavior, not implementation: assertions read the store snapshot and
// the rendered menu — never the component's internals.
//
// jsdom facts this file works around (all verified in-session):
//   - Radix opens the content on ANY contextmenu event on the trigger;
//     content is portaled to document.body → screen queries.
//   - Radix MenuItem selects on a plain click (onClick → handleSelect
//     dispatches the menu.itemSelect custom event → onSelect) — so
//     fireEvent.click(item) runs the action.
//   - The menu content renders asynchronously → findByRole/waitFor.
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import {
  IDENTITY_MATRIX,
  applyToPoint,
  createDefaultStyle,
  createEditorStore,
  matrixRotationDeg,
  rotationAround,
  shapeWorldBox,
} from "../index"
import type {
  EditorStoreFacade,
  Matrix6,
  RectShape,
  Shape,
} from "../index"

import { CanvasContextMenu } from "./CanvasContextMenu"

afterEach(() => {
  cleanup()
})

interface Setup {
  facade: EditorStoreFacade
  svgEl: SVGSVGElement
}

function setup(shapes: RectShape[] = []): Setup {
  const facade = createEditorStore()
  for (const shape of shapes) {
    facade.commands.dispatch({ type: "add-shape", shape })
  }
  const utils = render(
    <CanvasContextMenu facade={facade}>
      <svg aria-label="canvas" />
    </CanvasContextMenu>
  )
  const svgEl = utils.container.querySelector("svg")
  if (svgEl === null) throw new Error("trigger svg not rendered")
  return { facade, svgEl: svgEl as SVGSVGElement }
}

function rectShape(overrides: Partial<RectShape> = {}): RectShape {
  return {
    id: "r1",
    kind: "rect",
    x: 100,
    y: 100,
    width: 100,
    height: 100,
    style: createDefaultStyle(),
    transform: IDENTITY_MATRIX,
    ...overrides,
  }
}

/** Open the menu (Radix renders the content async) and return the
 *  document-body queries scoped to the open menu. */
async function openMenu(svgEl: SVGSVGElement): Promise<void> {
  fireEvent.contextMenu(svgEl)
  await screen.findByRole("menu")
}

const item = (name: string | RegExp): HTMLElement =>
  screen.getByRole("menuitem", { name })

const shapesOf = (facade: EditorStoreFacade) =>
  facade.store.getSnapshot().document.shapes

const selectionOf = (facade: EditorStoreFacade) =>
  facade.store.getSnapshot().selection

describe("CanvasContextMenu: the item set", () => {
  it("a selected rect shows the full menu — and NO Paste without a clipboard", async () => {
    const { facade, svgEl } = setup([rectShape()])
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    for (const label of [
      "Cut",
      "Copy",
      "Duplicate",
      /^Delete/, // the accessible name includes the "Del" hint
      "Bring to front",
      "Bring forward",
      "Send backward",
      "Send to back",
      "Flip horizontal",
      "Flip vertical",
      "Rotate 90° clockwise",
      "Rotate 90° counter-clockwise",
      "Reset rotation",
    ] as (string | RegExp)[]) {
      expect(item(label)).toBeTruthy()
    }
    expect(screen.queryByText("Paste")).toBeNull()
  })

  it("Delete carries the ONE bound shortcut hint (Del)", async () => {
    const { facade, svgEl } = setup([rectShape()])
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    expect(item(/^Delete/).textContent).toContain("Del")
  })
})

describe("CanvasContextMenu: clipboard section", () => {
  it("Copy then Paste lands a clone IN PLACE and selects it — one undo entry", async () => {
    const { facade, svgEl } = setup([rectShape()])
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    fireEvent.click(item("Copy"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    await openMenu(svgEl)
    fireEvent.click(item("Paste"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    expect(shapesOf(facade)).toHaveLength(2)
    const pasted = shapesOf(facade)[1] as RectShape | undefined
    expect(pasted?.id).toBe("s1") // fresh id — taken = {r1}
    // In place: same geometry as the source (the clipboard's own coords).
    expect(pasted?.x).toBe(100)
    expect(pasted?.y).toBe(100)
    expect(selectionOf(facade)).toEqual(["s1"])
    act(() => {
      facade.commands.undo()
    })
    expect(shapesOf(facade)).toHaveLength(1)
  })

  it("Cut removes the selection AND keeps it pasteable", async () => {
    // After the cut nothing is selected, so the menu needs a shape to act
    // on before Paste can appear (the SvgCanvas gate suppresses an empty
    // right-click — the real-app path; here the menu simply has no items
    // without a selection). Selecting a live shape is the honest reopen.
    const { facade, svgEl } = setup([rectShape()])
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    fireEvent.click(item("Cut"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    expect(shapesOf(facade)).toHaveLength(0)
    act(() => {
      facade.commands.dispatch({
        type: "add-shape",
        shape: rectShape({ id: "r2" }),
      })
      facade.commands.select(["r2"])
    })
    await openMenu(svgEl)
    fireEvent.click(item("Paste"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    // The cut shape comes back IN PLACE with a fresh id (taken = {r2}).
    expect(shapesOf(facade)).toHaveLength(2)
    const pasted = shapesOf(facade)[1] as RectShape | undefined
    expect(pasted?.id).toBe("s1")
    expect(pasted?.x).toBe(100)
    expect(pasted?.y).toBe(100)
  })
})

describe("CanvasContextMenu: object section", () => {
  it("Delete removes the selection; undo restores it (one entry)", async () => {
    const { facade, svgEl } = setup([rectShape()])
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    fireEvent.click(item(/^Delete/))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    expect(shapesOf(facade)).toHaveLength(0)
    act(() => {
      facade.commands.undo()
    })
    expect(shapesOf(facade)).toHaveLength(1)
  })

  it("Duplicate appends a fresh-id clone on top and selects it", async () => {
    const { facade, svgEl } = setup([rectShape()])
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    fireEvent.click(item("Duplicate"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    expect(shapesOf(facade)).toHaveLength(2)
    const clone = shapesOf(facade)[1]
    expect(clone?.id).toBe("s1")
    expect(selectionOf(facade)).toEqual(["s1"])
    act(() => {
      facade.commands.undo()
    })
    expect(shapesOf(facade)).toHaveLength(1)
  })

  it("Bring forward moves a contiguous selection up as one unit (§2.1.5)", async () => {
    // Three shapes, the bottom two selected: "forward" swaps each target
    // with the single non-target above it → the pair moves up one step.
    const { facade, svgEl } = setup([
      rectShape({ id: "r1" }),
      rectShape({ id: "r2", x: 300 }),
      rectShape({ id: "r3", x: 500 }),
    ])
    act(() => {
      facade.commands.select(["r1", "r2"])
    })
    await openMenu(svgEl)
    fireEvent.click(item("Bring forward"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    expect(shapesOf(facade).map((s) => s.id)).toEqual(["r3", "r1", "r2"])
    act(() => {
      facade.commands.undo()
    })
    expect(shapesOf(facade).map((s) => s.id)).toEqual(["r1", "r2", "r3"])
  })
})

describe("CanvasContextMenu: transform section", () => {
  it("Flip horizontal mirrors about the shape's own box center — exact matrix", async () => {
    // rect(100,100,100,100): center (150,150) → x' = −x + 300.
    const { facade, svgEl } = setup([rectShape()])
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    fireEvent.click(item("Flip horizontal"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    expect(shapesOf(facade)[0]?.transform).toEqual([-1, 0, 0, 1, 300, 0])
  })

  it("Rotate 90° clockwise pivots the corner (100,100) to (200,100)", async () => {
    const { facade, svgEl } = setup([rectShape()])
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    fireEvent.click(item(/Rotate 90° clockwise/))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    const transform = shapesOf(facade)[0]?.transform
    expect(transform).toBeDefined()
    const [x, y] = applyToPoint(transform as Matrix6, 100, 100)
    // rotationAround carries cos/sin epsilon (~6e-17) — invisible at any
    // rendered precision; toBeCloseTo is the honest assertion.
    expect(x).toBeCloseTo(200, 6)
    expect(y).toBeCloseTo(100, 6)
  })

  it("Flip on a MULTI-selection pivots the UNION box center", async () => {
    // Union box x 100..350 → center (225,150) → x' = −x + 450 for both.
    const { facade, svgEl } = setup([
      rectShape({ id: "r1", x: 100 }),
      rectShape({ id: "r2", x: 250 }),
    ])
    act(() => {
      facade.commands.select(["r1", "r2"])
    })
    await openMenu(svgEl)
    fireEvent.click(item("Flip horizontal"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    const shapes = shapesOf(facade)
    expect(shapes[0]?.transform).toEqual([-1, 0, 0, 1, 450, 0])
    expect(shapes[1]?.transform).toEqual([-1, 0, 0, 1, 450, 0])
  })

  it("Reset rotation zeroes the angle IN PLACE (the shape does not move)", async () => {
    // A 45°-rotated rect: reset pivots the matrix by −45° about the world
    // box center, so the SHAPE stays put (its world-box CENTER is the
    // invariant — the axis-aligned box itself shrinks to the unrotated
    // footprint, which is exactly "in place").
    const rotated = rotationAround(150, 150, 45)
    const { facade, svgEl } = setup([rectShape({ transform: rotated })])
    const shapeBefore = shapesOf(facade)[0] as Shape
    const before = shapeWorldBox(shapeBefore)
    act(() => {
      facade.commands.select(["r1"])
    })
    await openMenu(svgEl)
    fireEvent.click(item("Reset rotation"))
    await waitFor(() => {
      expect(screen.queryByRole("menu")).toBeNull()
    })
    const shapeAfter = shapesOf(facade)[0] as Shape
    expect(matrixRotationDeg(shapeAfter.transform)).toBeCloseTo(0, 6)
    const box = shapeWorldBox(shapeAfter)
    expect(box.x + box.width / 2).toBeCloseTo(before.x + before.width / 2, 6)
    expect(box.y + box.height / 2).toBeCloseTo(before.y + before.height / 2, 6)
    // The unrotated footprint: the shape's own x/y/width/height.
    expect(box.x).toBeCloseTo(100, 6)
    expect(box.y).toBeCloseTo(100, 6)
    expect(box.width).toBeCloseTo(100, 6)
    expect(box.height).toBeCloseTo(100, 6)
  })
})
