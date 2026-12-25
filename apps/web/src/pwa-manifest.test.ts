// pwa-manifest.test.ts — pins the PWA installability contract (TODO Step 5).
// The manifest IS the whole installability contract: Chrome's install
// promotion no longer requires a service worker (dropped in 108/112), it
// requires a parseable manifest linked from the document with name/
// short_name, start_url, a standalone-family display and 192px + 512px
// icons that actually resolve. This test keeps the shipped manifest honest:
// required members present and every declared icon exists on disk under
// public/ (the scaffold manifest this replaced referenced two PNGs that
// never existed).
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

import { describe, expect, it } from "vitest"

// Vitest runs each workspace with the workspace root as cwd; jsdom turns
// import.meta.url into an http URL, so paths resolve off process.cwd().
const PUBLIC = resolve(process.cwd(), "public")

const manifest = JSON.parse(
  readFileSync(resolve(PUBLIC, "manifest.json"), "utf8")
) as {
  name?: string
  short_name?: string
  start_url?: string
  display?: string
  prefer_related_applications?: boolean
  icons?: Array<{ src: string; sizes: string; type: string; purpose?: string }>
}

describe("PWA manifest (installability)", () => {
  it("carries the members Chrome's install criteria require", () => {
    expect(Boolean(manifest.name ?? manifest.short_name)).toBe(true)
    expect(manifest.start_url).toBeTruthy()
    expect([
      "fullscreen",
      "standalone",
      "minimal-ui",
      "window-controls-overlay",
    ]).toContain(manifest.display)
    expect(manifest.prefer_related_applications).not.toBe(true)
  })

  it("declares the required 192px and 512px icons", () => {
    const sizes = (manifest.icons ?? []).map((icon) => icon.sizes)
    expect(sizes).toContain("192x192")
    expect(sizes).toContain("512x512")
  })

  it("ships every declared icon under public/ (nothing 404s on install)", () => {
    expect((manifest.icons ?? []).length).toBeGreaterThan(0)
    for (const icon of manifest.icons ?? []) {
      expect(icon.src.startsWith("/"), icon.src).toBe(true)
      expect(icon.type, icon.src).toBe("image/png")
      // icon.src is root-relative ("/x.png"); resolve() would treat a
      // leading slash as absolute, so re-root it under PUBLIC.
      expect(existsSync(resolve(PUBLIC, `.${icon.src}`)), icon.src).toBe(true)
    }
  })

  it("declares a maskable icon — the source PNGs are transparent, so a bare copy is not maskable-safe", () => {
    const maskable = (manifest.icons ?? []).filter(
      (icon) => icon.purpose === "maskable"
    )
    expect(maskable.length).toBeGreaterThan(0)
  })
})
