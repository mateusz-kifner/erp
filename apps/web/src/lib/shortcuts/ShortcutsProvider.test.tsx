// ShortcutsProvider.test.tsx — the 6.9 integration proof: the provider over
// a REAL minimal TanStack router (the app's own createRoute/createRouter/
// createMemoryHistory API — the file-based tree's manual counterpart), with
// the provider mounted at the /erp LAYOUT level exactly like routes/erp.tsx
// mounts it (TranslationsProvider > ShortcutsProvider > Outlet).
//
// Pinned here: goto navigation through the real router, the already-on-
// section no-op, the command registry (fire + consume, unregistered
// pass-through, unmount cleanup), the typing guard and the
// defaultPrevented coexistence rule AT THE LISTENER LEVEL (the pure matcher
// pins them too — shortcuts.test.ts), and the "?" cheat-sheet toggle incl.
// goto-closes-dialog.
import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router"
import { TranslationsProvider } from "@bluevoid/i18n"

import { ShortcutsProvider, useAppShortcut } from "./ShortcutsProvider"

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

let newHandlerCalls = 0

/** Stands in for a list page: registers the page's create action. */
function RegisteringPage() {
  useAppShortcut("new", () => {
    newHandlerCalls += 1
  })
  return (
    <div>
      <div>registering-page</div>
      {/* The typing-guard probe: a real input inside the page. */}
      <input aria-label="probe" />
    </div>
  )
}

/** Stands in for a page WITHOUT a create action (tasks, calendar, …). */
function PlainPage() {
  return <div>plain-page</div>
}

/** The test tree mirrors the app: /erp layout (provider) + section leaves. */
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
  const taskRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "task",
    component: RegisteringPage,
  })
  const customerRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "customer",
    component: PlainPage,
  })
  const calendarRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "calendar",
    component: PlainPage,
  })
  const plainRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "plain",
    component: PlainPage,
  })
  const routeTree = rootRoute.addChildren([
    erpRoute.addChildren([taskRoute, customerRoute, calendarRoute, plainRoute]),
  ])
  return createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  })
}

async function setup(initialPath = "/erp/task") {
  const router = buildRouter(initialPath)
  await router.load()
  render(<RouterProvider router={router} />)
  return router
}

/** Fire a keypress at the document (the provider's listener level). */
function press(
  key: string,
  init: KeyboardEventInit = {},
  target: Element | Document = document
) {
  return fireEvent.keyDown(target, {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

beforeEach(() => {
  newHandlerCalls = 0
})

afterEach(() => {
  cleanup()
})

describe("ShortcutsProvider — navigation (goto)", () => {
  it("Alt+2 navigates to /erp/customer through the real router", async () => {
    const router = await setup("/erp/task")
    press("2", { altKey: true })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/erp/customer")
    })
  })

  it("Alt+1 on /erp/task is a no-op (already on the section)", async () => {
    const router = await setup("/erp/task")
    // Not prevented — the layer acted on nothing.
    const notPrevented = press("1", { altKey: true })
    expect(notPrevented).toBe(true)
    // Give a wrong goto a chance to fire, then assert the location held.
    await new Promise((r) => setTimeout(r, 50))
    expect(router.state.location.pathname).toBe("/erp/task")
  })

  it("Alt+6 navigates to /erp/calendar", async () => {
    const router = await setup("/erp/task")
    press("6", { altKey: true })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/erp/calendar")
    })
  })
})

describe("ShortcutsProvider — command registry", () => {
  it("Alt+N fires the registered command AND consumes the event", async () => {
    await setup("/erp/task")
    const prevented = press("n", { altKey: true })
    expect(newHandlerCalls).toBe(1)
    // fireEvent returns false when the listener preventDefaulted.
    expect(prevented).toBe(false)
  })

  it("Alt+N passes through on a page without a registered command", async () => {
    const router = await setup("/erp/task")
    // `href`, not `to`: the global Register augmentation types `to` against
    // the APP's route tree, not this test tree.
    await router.navigate({ href: "/erp/plain" })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/erp/plain")
    })
    newHandlerCalls = 0
    const notPrevented = press("n", { altKey: true })
    expect(newHandlerCalls).toBe(0)
    expect(notPrevented).toBe(true)
  })

  it("unmounting the registering page unregisters the command", async () => {
    const router = await setup("/erp/task")
    await router.navigate({ href: "/erp/plain" })
    await waitFor(() => {
      expect(screen.queryByText("registering-page")).toBeNull()
    })
    press("n", { altKey: true })
    expect(newHandlerCalls).toBe(0)
  })

  it("useAppShortcut without a provider is a no-op (?no-ui popups)", () => {
    function Popup() {
      useAppShortcut("new", () => {
        newHandlerCalls += 1
      })
      return <div>popup</div>
    }
    render(<Popup />)
    expect(screen.getByText("popup")).toBeTruthy()
    press("n", { altKey: true })
    expect(newHandlerCalls).toBe(0)
  })
})

describe("ShortcutsProvider — coexistence rules at the listener", () => {
  it("the typing guard stands the layer down inside a real input", async () => {
    const router = await setup("/erp/task")
    const input = screen.getByLabelText("probe")
    press("2", { altKey: true }, input)
    await new Promise((r) => setTimeout(r, 50))
    expect(router.state.location.pathname).toBe("/erp/task")
  })

  it("a keypress already consumed before it reaches document stands down", async () => {
    // The editor-seam scenario: a consumer BEFORE the app layer (the canvas
    // chain's preventDefault, at a node inside the document) wins the key —
    // the event bubbles to document with defaultPrevented === true and the
    // app layer must navigate NOWHERE.
    const router = buildRouter("/erp/task")
    await router.load()
    render(<RouterProvider router={router} />)
    const host = document.createElement("div")
    document.body.appendChild(host)
    host.addEventListener("keydown", (ev) => ev.preventDefault())
    host.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "6",
        altKey: true,
        bubbles: true,
        cancelable: true,
      })
    )
    await new Promise((r) => setTimeout(r, 50))
    expect(router.state.location.pathname).toBe("/erp/task")
    host.remove()
  })
})

describe("ShortcutsProvider — the cheat-sheet dialog", () => {
  it('"?" opens the dialog (default locale pl), "?" again closes it', async () => {
    await setup("/erp/task")
    press("?", { shiftKey: true })
    expect(await screen.findByText("Skróty klawiszowe")).toBeTruthy()
    press("?", { shiftKey: true })
    await waitFor(() => {
      expect(screen.queryByText("Skróty klawiszowe")).toBeNull()
    })
  })

  it("a goto navigation closes the open dialog", async () => {
    const router = await setup("/erp/task")
    press("?", { shiftKey: true })
    await screen.findByText("Skróty klawiszowe")
    press("6", { altKey: true })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/erp/calendar")
    })
    await waitFor(() => {
      expect(screen.queryByText("Skróty klawiszowe")).toBeNull()
    })
  })

  it("the dialog lists every navigation target + the action rows", async () => {
    await setup("/erp/task")
    press("?", { shiftKey: true })
    const dialog = await screen.findByRole("dialog")
    // The ten section labels (pl dictionary values — single source: the
    // NAVIGATION_TARGETS table the matcher navigates by).
    for (const label of [
      "zadania",
      "klienci",
      "zamówienia",
      "produkty",
      "wydatki",
      "Kalendarz",
      "Czaty",
      "emalie",
      "ustawienia",
      "Edytor SVG",
    ]) {
      expect(dialog.textContent).toContain(label)
    }
    // The key clusters.
    for (const kbd of ["Alt+1", "Alt+0", "Alt+N", "Ctrl+K", "/", "?", "Esc"]) {
      expect(dialog.textContent).toContain(kbd)
    }
    // The action names + notes (pl).
    expect(dialog.textContent).toContain("Nowy element")
    expect(dialog.textContent).toContain("Szukaj")
    expect(dialog.textContent).toContain("edytor SVG")
  })
})
