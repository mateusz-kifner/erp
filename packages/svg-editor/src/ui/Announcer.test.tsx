// @vitest-environment jsdom
// Announcer tests (step 6.8, stage S11 — the §5.4 a11y proof): the two
// sr-only aria-live="polite" regions announce selection (kind + WORLD size)
// and tool switches; empty selection stays silent.
import { act, cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import {
  createDefaultStyle,
  createDefaultToolRegistry,
  createEditorStore,
  IDENTITY_MATRIX,
  RECT_TOOL_ID,
} from "../index"
import type { EditorStoreFacade, RectShape } from "../index"

import { Announcer } from "./Announcer"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

afterEach(() => {
  cleanup()
})

interface Setup {
  facade: EditorStoreFacade
  /** [0] = selection region, [1] = tool region (mount order). */
  regions: HTMLElement[]
}

function setup(): Setup {
  const facade = createEditorStore()
  const registry = createDefaultToolRegistry()
  const { container } = render(
    <Announcer facade={facade} registry={registry} />
  )
  const regions = Array.from(
    container.querySelectorAll<HTMLElement>('[aria-live="polite"]')
  )
  return { facade, regions }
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

// ---------------------------------------------------------------------------
// 1. Region shape (§5.4)
// ---------------------------------------------------------------------------

describe("Announcer: regions (§5.4)", () => {
  it("mounts TWO polite sr-only regions, initial content silent-or-tool", () => {
    const { regions } = setup()
    expect(regions).toHaveLength(2)
    for (const region of regions) {
      expect(region.className).toContain("sr-only")
      expect(region.getAttribute("aria-live")).toBe("polite")
    }
    // Initial paint: nothing selected → silence; the initial tool is named
    // (a live region only announces CHANGES — first paint is silent anyway,
    // recorded in the component header).
    expect(regions[0]?.textContent).toBe("")
    expect(regions[1]?.textContent).toBe("Select tool")
  })
})

// ---------------------------------------------------------------------------
// 2. Selection announcements
// ---------------------------------------------------------------------------

describe("Announcer: selection messages", () => {
  it("single selection announces kind + world size", () => {
    const { facade, regions } = setup()
    act(() => {
      facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
      facade.commands.select(["r1"])
    })
    expect(regions[0]?.textContent).toBe("Rectangle selected, 100 by 100")
  })

  it("size is the WORLD AABB — transform-aware, round3-formatted", () => {
    const { facade, regions } = setup()
    // 100×50 under scale(2, 3) → the announced footprint is 200 by 150
    // (shapeWorldBox — NOT the raw geometry), matching §5.4's "kind + size".
    act(() => {
      facade.commands.dispatch({
        type: "add-shape",
        shape: rectShape({
          width: 100,
          height: 50,
          transform: [2, 0, 0, 3, 0, 0],
        }),
      })
      facade.commands.select(["r1"])
    })
    expect(regions[0]?.textContent).toBe("Rectangle selected, 200 by 150")
  })

  it("multi selection announces the count", () => {
    const { facade, regions } = setup()
    act(() => {
      facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
      facade.commands.dispatch({
        type: "add-shape",
        shape: rectShape({ id: "r2", x: 300 }),
      })
      facade.commands.select(["r1", "r2"])
    })
    expect(regions[0]?.textContent).toBe("2 shapes selected")
  })

  it("deselection returns the region to silence", () => {
    const { facade, regions } = setup()
    act(() => {
      facade.commands.dispatch({ type: "add-shape", shape: rectShape() })
      facade.commands.select(["r1"])
    })
    expect(regions[0]?.textContent).not.toBe("")
    act(() => {
      facade.commands.select([])
    })
    expect(regions[0]?.textContent).toBe("")
  })
})

// ---------------------------------------------------------------------------
// 3. Tool announcements
// ---------------------------------------------------------------------------

describe("Announcer: tool messages", () => {
  it("tool switches announce the registry's display name", () => {
    const { facade, regions } = setup()
    act(() => {
      facade.commands.setTool(RECT_TOOL_ID)
    })
    expect(regions[1]?.textContent).toBe("Rectangle tool")
    // The selection channel is untouched by a tool switch (two regions,
    // recorded: they cannot squash each other).
    expect(regions[0]?.textContent).toBe("")
  })
})
