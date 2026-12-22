// Registry smoke test (step 3, stage 2): the TODO bar is "one page per
// component" — this test holds that bar (unique slug per entry, resolution
// by slug) and proves every page renders under jsdom without crashing.
// Deeper per-component behaviour coverage belongs to the component-tests
// stage; the pages themselves are the interactive proof.

import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { TranslationsProvider } from "@bluevoid/i18n"

import { getTestPage, testPages } from "./registry"

afterEach(cleanup)

describe("registry", () => {
  it("has one page per component — 51 unique slugs", () => {
    // 44 base modules + the custom pagination + use-color-scheme hook +
    // the 5 customs (color-picker, multi-select, display-cell,
    // display-cell-expanding, simple-tooltip).
    const slugs = testPages.map((page) => page.slug)
    expect(new Set(slugs).size).toBe(slugs.length)
    expect(slugs.length).toBe(51)
  })

  it("resolves every page by slug", () => {
    for (const page of testPages) {
      expect(getTestPage(page.slug)).toBe(page)
    }
    expect(getTestPage("does-not-exist")).toBeUndefined()
  })
})

describe("pages render (jsdom)", () => {
  for (const page of testPages) {
    it(`renders the ${page.title} page`, () => {
      const Component = page.Component
      render(
        <TranslationsProvider>
          <Component />
        </TranslationsProvider>,
      )
    })
  }
})