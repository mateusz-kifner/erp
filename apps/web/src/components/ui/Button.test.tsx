// Button.test.tsx — pins the 6.5 B1 hardening (the S15 residual, plan C1):
// - `asChild` passes the single child straight through to Slot — the section
//   guards ({!!leftSection && …}{children}{!!rightSection && …}) used to
//   hand Slot an array under asChild, breaking the single-child contract
//   (S15 avoided the page crash locally with a plain anchor; see
//   step6-email-s15-report.md §5).
// - left/right sections still render on the native button path (the legacy
//   extension the ported pages rely on).
// - `buttonVariants` is unchanged for the existing sizes (76 call sites).
// - the new additive registry icon sizes (icon-xs/icon-sm/icon-lg) render —
//   AttachmentAction and friends compose against them (plan §6.3).
import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import Button, { buttonVariants } from "./Button"

afterEach(cleanup)

describe("Button asChild (6.5 C1 — S15 residual)", () => {
  it("passes a single child through to Slot (the child renders)", () => {
    render(
      <Button asChild>
        <a href="/target">Connect</a>
      </Button>,
    )
    const link = screen.getByRole("link", { name: "Connect" })
    expect(link.tagName).toBe("A")
    expect(link.getAttribute("href")).toBe("/target")
  })

  it("merges the variant classes onto the child element", () => {
    render(
      <Button asChild variant="outline">
        <a href="/x">Go</a>
      </Button>,
    )
    const link = screen.getByRole("link", { name: "Go" })
    expect(link.className).toContain("rounded-md")
    expect(link.className).toContain("border-input")
  })

  it("passes the single child through even when sections are given (button-path-only contract)", () => {
    render(
      <Button asChild leftSection={<span data-testid="left" />}>
        <a href="/x">Go</a>
      </Button>,
    )
    // The anchor survives (the child is NOT dropped by Slot) and the
    // section placeholder is not rendered — sections are a button-path
    // feature only.
    expect(screen.getByRole("link", { name: "Go" })).toBeTruthy()
    expect(screen.queryByTestId("left")).toBeNull()
  })
})

describe("Button native path", () => {
  it("renders the left/right sections around the children", () => {
    render(
      <Button
        leftSection={<span data-testid="left" />}
        rightSection={<span data-testid="right" />}
      >
        Go
      </Button>,
    )
    expect(screen.getByTestId("left")).toBeTruthy()
    expect(screen.getByTestId("right")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Go" })).toBeTruthy()
  })

  it("renders children when no sections are given", () => {
    render(<Button>Go</Button>)
    expect(screen.getByRole("button", { name: "Go" })).toBeTruthy()
  })
})

describe("buttonVariants", () => {
  it("is unchanged for the existing sizes", () => {
    expect(buttonVariants({ size: "xs" })).toContain("h-6 px-2")
    expect(buttonVariants({ size: "sm" })).toContain("h-9 rounded-md px-3")
    expect(buttonVariants({ size: "default" })).toContain("h-10 px-4 py-2")
    expect(buttonVariants({ size: "lg" })).toContain("h-11 rounded-md px-8 text-lg")
    expect(buttonVariants({ size: "xl" })).toContain("h-14 rounded-md px-10 text-xl")
    expect(buttonVariants({ size: "icon" })).toContain("h-10 w-10")
  })

  it("adds the registry icon sizes (6.5 C1 — upstream vega dimensions)", () => {
    expect(buttonVariants({ size: "icon-xs" })).toContain("size-6")
    expect(buttonVariants({ size: "icon-sm" })).toContain("size-8")
    expect(buttonVariants({ size: "icon-lg" })).toContain("size-10")
  })
})