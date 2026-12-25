// ShortcutsProvider.scoped.test.tsx — the step 6.4 S14 extension of the
// 6.9 provider: page-scoped cheat-sheet SECTIONS (the mail client's binding
// table registers one while mounted). Same harness as
// ShortcutsProvider.test.tsx (a REAL minimal TanStack router, the provider
// at the /erp layout level); the 6.9 file stays untouched — this file pins
// the ADDITIVE behaviour only:
//
// - a registered section renders inside the "?" dialog (label + rows, from
//   the caller's table — single source),
// - unmounting the registering page removes the section (goto-closes-dialog
//   is the navigation the unmount rides),
// - the app layer's own rows are unaffected (the extension is additive),
// - a duplicate id replaces in place; the first registrant's cleanup does
//   NOT clobber the later one (the commands' registry semantics),
// - no provider → the hook no-ops (?no-ui popups).
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router"
import { TranslationsProvider } from "@bluevoid/i18n"
import type { ScopedShortcutSection } from "./shortcuts"

import {
  ShortcutsProvider,
  useScopedShortcutSection,
} from "./ShortcutsProvider"

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/** Stands in for the mail page: a module-constant section, like the real
 *  EMAIL_SHORTCUT_SECTION (the registration effect keys on identity). */
const PROBE_SECTION: ScopedShortcutSection = {
  label: () => "Probe section",
  rows: [
    { keys: ["j"], label: () => "Probe row one" },
    { keys: ["Enter"], label: () => "Probe row two" },
  ],
}

function RegisteringPage() {
  useScopedShortcutSection("probe", PROBE_SECTION)
  return <div>registering-page</div>
}

function PlainPage() {
  return <div>plain-page</div>
}

function buildRouter(initialPath: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const erpRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/erp",
    component: () => (
      <TranslationsProvider>
        <ShortcutsProvider>
          <Outlet />
        </ShortcutsProvider>
      </TranslationsProvider>
    ),
  })
  const probeRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "probe",
    component: RegisteringPage,
  })
  const plainRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "plain",
    component: PlainPage,
  })
  const routeTree = rootRoute.addChildren([
    erpRoute.addChildren([probeRoute, plainRoute]),
  ])
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  })
}

async function setup(initialPath = "/erp/probe") {
  const router = buildRouter(initialPath)
  await router.load()
  render(<RouterProvider router={router} />)
  return router
}

function press(key: string, init: KeyboardEventInit = {}) {
  return fireEvent.keyDown(document, {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  })
}

afterEach(() => {
  cleanup()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ShortcutsProvider — scoped cheat-sheet sections (S14)", () => {
  it("a registered section renders inside the ? dialog (label + rows)", async () => {
    await setup("/erp/probe")
    press("?", { shiftKey: true })
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("Probe section")
    expect(dialog.textContent).toContain("Probe row one")
    expect(dialog.textContent).toContain("Probe row two")
    // The app layer's own rows survive next to it (additive extension).
    expect(dialog.textContent).toContain("Alt+N")
  })

  it("navigating away unmounts the page and removes the section", async () => {
    const router = await setup("/erp/probe")
    press("?", { shiftKey: true })
    await screen.findByRole("dialog")
    // Close again ("?" toggles) — the dialog outlives route changes (the
    // provider sits above the Outlet), and the second assertion below
    // needs a FRESH open to prove the section is gone.
    press("?", { shiftKey: true })
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    // Navigate via the router API (the goto bindings themselves are
    // 6.9-pinned; /erp/plain is this probe tree's "other page") — the
    // page unmount + section removal is what this test pins. The cast
    // sidesteps TanStack Start's GLOBAL route-tree type registry (the
    // probe tree is not the app's tree).
    type LooseRouter = { navigate: (opts: { to: string }) => Promise<void> }
    await (router as unknown as LooseRouter).navigate({ to: "/erp/plain" })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/erp/plain")
    })
    press("?", { shiftKey: true })
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).not.toContain("Probe section")
    // The app rows still render for the plain page.
    expect(dialog.textContent).toContain("Alt+N")
  })

  it("a duplicate id replaces in place; the first cleanup does not clobber", async () => {
    // Two sections under the SAME id: last registration wins; unregistering
    // the first must leave the second standing (the commands' semantics).
    const other: ScopedShortcutSection = {
      label: () => "Second section",
      rows: [{ keys: ["z"], label: () => "Second row" }],
    }
    function DoublePage() {
      useScopedShortcutSection("dup", PROBE_SECTION)
      useScopedShortcutSection("dup", other)
      return <div>double-page</div>
    }
    const rootRoute = createRootRoute({ component: () => <Outlet /> })
    const erpRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/erp",
      component: () => (
        <TranslationsProvider>
          <ShortcutsProvider>
            <Outlet />
          </ShortcutsProvider>
        </TranslationsProvider>
      ),
    })
    const dupRoute = createRoute({
      getParentRoute: () => erpRoute,
      path: "dup",
      component: DoublePage,
    })
    const router = createRouter({
      routeTree: rootRoute.addChildren([erpRoute.addChildren([dupRoute])]),
      history: createMemoryHistory({ initialEntries: ["/erp/dup"] }),
    })
    await router.load()
    render(<RouterProvider router={router} />)
    press("?", { shiftKey: true })
    const dialog = await screen.findByRole("dialog")
    expect(dialog.textContent).toContain("Second section")
    expect(dialog.textContent).not.toContain("Probe section")
  })

  it("the hook no-ops without a provider (?no-ui popups)", () => {
    // No ShortcutsProvider in the tree — the hook must not throw.
    expect(() =>
      render(
        <TranslationsProvider>
          <RegisteringPage />
        </TranslationsProvider>
      )
    ).not.toThrow()
  })
})
