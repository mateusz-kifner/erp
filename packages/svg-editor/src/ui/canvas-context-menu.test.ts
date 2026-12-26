// @vitest-environment jsdom
// canvas-context-menu tests (TODO 6.14d) — the PURE item model, the
// applicability decision, and the fresh-id scan. Behavior, not
// implementation: these tests pin WHAT the menu shows and WHAT ids
// cloning hands out; the component's wiring lives in
// ./CanvasContextMenu.test.tsx.
import { IDENTITY_MATRIX, createDefaultStyle } from "../index"
import type { RectShape, ShapeKind } from "../index"
import { describe, expect, it } from "vitest"

import { canvasMenuEntriesFor, withFreshIds } from "./canvas-context-menu"

const ALL_KINDS: readonly ShapeKind[] = [
  "rect",
  "ellipse",
  "line",
  "path",
  "polyline",
  "polygon",
]

/** The full menu WITHOUT a clipboard — the exact entry sequence in
 *  display order (sections separated). Written out literally so a
 *  reordering or a dropped item fails here, not in a snapshot. */
const FULL_MENU_NO_CLIPBOARD = [
  "cut",
  "copy",
  "separator",
  "duplicate",
  "delete",
  "separator",
  "to-front",
  "forward",
  "backward",
  "to-back",
  "separator",
  "flip-horizontal",
  "flip-vertical",
  "rotate-cw",
  "rotate-ccw",
  "reset-rotation",
] as const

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

describe("canvasMenuEntriesFor", () => {
  it("no selection → no entries (total: the empty case is defined)", () => {
    expect(canvasMenuEntriesFor({ kinds: [], hasClipboard: false })).toEqual([])
  })

  it("selection, no clipboard → the exact full sequence (paste hidden)", () => {
    expect(
      canvasMenuEntriesFor({ kinds: ["rect"], hasClipboard: false })
    ).toEqual([...FULL_MENU_NO_CLIPBOARD])
  })

  it("clipboard present → paste appears right after copy", () => {
    const entries = canvasMenuEntriesFor({
      kinds: ["rect"],
      hasClipboard: true,
    })
    expect(entries).toEqual([
      "cut",
      "copy",
      "paste",
      ...FULL_MENU_NO_CLIPBOARD.slice(2),
    ])
  })

  it("readonly kinds get the SAME items — no kind-gating of this menu", () => {
    // The recorded judgment: SHAPE_GEOMETRY_CAPABILITIES varies only
    // geometry-FIELD support (the panel's numeric inputs); this menu has
    // no field items and transform is universal per the map's contract.
    // Pinned here so a future kind-gated item must be a deliberate edit.
    for (const kind of ALL_KINDS) {
      expect(
        canvasMenuEntriesFor({ kinds: [kind], hasClipboard: false })
      ).toEqual([...FULL_MENU_NO_CLIPBOARD])
    }
  })

  it("mixed selection → the intersection (today the full set)", () => {
    // The common-subset mechanic: entries must equal the single-kind case
    // for EVERY kind in the mix (both capability rows agree today).
    const mixed = canvasMenuEntriesFor({
      kinds: ["rect", "path", "line", "polygon"],
      hasClipboard: false,
    })
    expect(mixed).toEqual([...FULL_MENU_NO_CLIPBOARD])
  })

  it("selection order does not change the menu", () => {
    expect(
      canvasMenuEntriesFor({ kinds: ["line", "rect"], hasClipboard: false })
    ).toEqual([...FULL_MENU_NO_CLIPBOARD])
  })
})

describe("withFreshIds", () => {
  it("hands out s1, s2… skipping every taken id", () => {
    const shapes = [rectShape({ id: "r1" }), rectShape({ id: "r2" })]
    const taken = new Set(["r1", "r2", "s1", "s3"])
    const clones = withFreshIds(shapes, taken)
    // First clone scans past the taken s1 → s2; the second scans past
    // s1, the new s2, and s3 → s4 (the scan skips ids the batch itself
    // handed out, not just the seed set).
    expect(clones.map((s) => s.id)).toEqual(["s2", "s4"])
  })

  it("nothing taken → s1, s2 (the plain case)", () => {
    const shapes = [rectShape({ id: "r1" }), rectShape({ id: "r2" })]
    const clones = withFreshIds(shapes, new Set(["r1", "r2"]))
    expect(clones.map((s) => s.id)).toEqual(["s1", "s2"])
  })

  it("preserves every field except id; does not mutate the sources", () => {
    const source = rectShape({
      id: "r1",
      x: 12.5,
      style: { ...createDefaultStyle(), fill: "#ff0000" },
      transform: [2, 0, 0, 2, 10, 10],
    })
    const clones = withFreshIds([source], new Set(["r1"]))
    expect(clones).toHaveLength(1)
    // The module's API is Shape[]; the field assertions need the rect
    // view (root tsc checks this file — no union-property access).
    const clone = clones[0] as RectShape | undefined
    if (clone === undefined) throw new Error("clone missing")
    expect(clone.id).toBe("s1")
    expect(clone.x).toBe(12.5)
    expect(clone.style.fill).toBe("#ff0000")
    expect(clone.transform).toEqual([2, 0, 0, 2, 10, 10])
    // Shallow copy semantics: the clone is a NEW object, the source is
    // untouched (the add-shapes reducer never sees the source's identity).
    expect(source.id).toBe("r1")
    expect(clones[0]).not.toBe(source)
  })

  it("empty input → empty output", () => {
    expect(withFreshIds([], new Set(["s1"]))).toEqual([])
  })

  it("a taken set that already contains batch ids is still collision-free", () => {
    // The component passes the DOCUMENT's ids; a caller passing ids the
    // batch itself uses must still get unique output (belt for the
    // add-shapes all-or-nothing reducer).
    const clones = withFreshIds(
      [rectShape({ id: "a" }), rectShape({ id: "b" }), rectShape({ id: "c" })],
      new Set(["s1", "s2"])
    )
    const ids = clones.map((s) => s.id)
    expect(ids).toEqual(["s3", "s4", "s5"])
    expect(new Set(ids).size).toBe(ids.length)
  })
})
