// navigationData entry test (step 6.8, stage S7): pins the plan §5.1 nav
// entry — visible (non-debug, chat precedent), the entryName matches
// `pathname.split("/")[2]` (Navigation.tsx's active-entry + header-lookup
// convention), and the gradient is set like every non-debug entry.
// The navigation itself is proven in the S7 dev-run (click → URL).
import { describe, expect, it } from "vitest"

import navigationData from "./navigationData"

describe("svg editor navigation entry", () => {
  it("is present, visible, and wired to /erp/svg-editor", () => {
    const entry = navigationData["svg-editor"]
    expect(entry).toBeDefined()
    expect(entry?.label).toBe("Edytor SVG")
    expect(entry?.href).toBe("/erp/svg-editor")
    // The rail matches entries against pathname.split("/")[2] — the
    // entryName MUST equal the route's last segment for the highlight.
    expect("/erp/svg-editor".split("/")[2]).toBe(entry?.entryName)
    expect(entry?.entryName).toBe("svg-editor")
    // Non-debug: always visible like chat (debug entries hide from the rail).
    expect(entry?.debug).toBeUndefined()
    expect(entry?.gradient).toEqual({
      from: "#0B7285",
      to: "#66A80F",
      deg: 105,
    })
  })

  it("has no gradient collision with any other entry", () => {
    const others = Object.entries(navigationData).filter(
      ([key]) => key !== "svg-editor"
    )
    for (const [, other] of others) {
      expect(other.gradient).not.toEqual(navigationData["svg-editor"]?.gradient)
    }
  })
})
