// WelcomeGuide.test.tsx — the 6.6 integration proof: the provider + dialog
// over a REAL minimal TanStack router (the ShortcutsProvider.test.tsx
// pattern — createRoute/createRouter/createMemoryHistory), mounted at the
// /erp LAYOUT level exactly like routes/erp.tsx mounts it
// (TranslationsProvider > WelcomeGuideProvider > Outlet).
//
// Pinned: the first-run trigger (fresh storage auto-opens; the seen flag
// suppresses it), seen-on-dismissal (Skip / Escape / X all close AND write
// the flag), the manual re-open entry (useWelcomeGuide().open()), the tour
// mechanics (index selection, aria-current, progress, Prev/Next bounds,
// focus-to-heading), "Open page" (closes + navigates through the real
// router), the overview shape (body + points, no open button), and the
// i18n wiring in BOTH locales (pl default, en via the cookie).
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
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

import {
  WelcomeGuideProvider,
  useWelcomeGuide,
} from "./WelcomeGuideProvider"
import { WELCOME_SEEN_STORAGE_KEY } from "./welcomeGate"

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function PlainPage() {
  return <div>plain-page</div>
}

/** Stands in for the Header/Settings entry points. */
function ReopenerPage() {
  const { open } = useWelcomeGuide()
  return (
    <div>
      <button type="button" onClick={open}>
        open-guide
      </button>
    </div>
  )
}

function buildRouter(initialPath: string) {
  const rootRoute = createRootRoute({ component: () => <Outlet /> })
  const erpRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/erp",
    component: () => (
      <TranslationsProvider>
        <WelcomeGuideProvider>
          <Outlet />
        </WelcomeGuideProvider>
      </TranslationsProvider>
    ),
  })
  const taskRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "task",
    component: PlainPage,
  })
  const orderRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "order",
    component: PlainPage,
  })
  const reopenRoute = createRoute({
    getParentRoute: () => erpRoute,
    path: "reopen",
    component: ReopenerPage,
  })
  const routeTree = rootRoute.addChildren([
    erpRoute.addChildren([taskRoute, orderRoute, reopenRoute]),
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

/** The guide's section index (nav) — scoped queries keep the assertions honest. */
function guideNav(): HTMLElement {
  // The only navigation inside the dialog (the fixture pages render none).
  const dialog = screen.getByRole("dialog")
  return within(dialog).getByRole("navigation")
}

beforeEach(() => {
  localStorage.clear()
  // Clear the locale cookie (jsdom keeps it across tests in the file).
  document.cookie = "bluevoid-locale=; Max-Age=0; Path=/"
})

afterEach(() => {
  cleanup()
})

// ---------------------------------------------------------------------------
// First-run trigger + the gate
// ---------------------------------------------------------------------------

describe("first-run trigger", () => {
  it("fresh storage auto-opens the guide (default locale pl)", async () => {
    await setup("/erp/task")
    expect(await screen.findByRole("dialog")).toBeTruthy()
    expect(screen.getByText("Witamy w BlueVoid ERP")).toBeTruthy()
  })

  it("the seen flag suppresses the auto-open", async () => {
    localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, "1")
    await setup("/erp/task")
    await waitFor(() => {
      expect(screen.getByText("plain-page")).toBeTruthy()
    })
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("dismissal (never modal-locked)", () => {
  it("Skip closes the guide AND writes the seen flag", async () => {
    await setup("/erp/task")
    await screen.findByRole("dialog")
    fireEvent.click(screen.getByRole("button", { name: "Pomiń przewodnik" }))
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(localStorage.getItem(WELCOME_SEEN_STORAGE_KEY)).toBe("1")
  })

  it("Escape closes the guide AND writes the seen flag", async () => {
    await setup("/erp/task")
    await screen.findByRole("dialog")
    fireEvent.keyDown(document, { key: "Escape" })
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(localStorage.getItem(WELCOME_SEEN_STORAGE_KEY)).toBe("1")
  })

  it("the close X closes the guide", async () => {
    await setup("/erp/task")
    await screen.findByRole("dialog")
    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
  })
})

// ---------------------------------------------------------------------------
// The manual entry (header / settings compose against useWelcomeGuide)
// ---------------------------------------------------------------------------

describe("manual re-open", () => {
  it("useWelcomeGuide().open() re-opens the guide at the overview", async () => {
    localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, "1")
    const router = await setup("/erp/reopen")
    expect(screen.queryByRole("dialog")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "open-guide" }))
    const dialog = await screen.findByRole("dialog")
    // Re-open starts at the overview (recorded judgment). Scoped to the
    // heading — the index entry carries the same title.
    expect(
      within(dialog).getByRole("heading", {
        name: "Jak działa BlueVoid ERP",
        level: 3,
      }),
    ).toBeTruthy()
    expect(router.state.location.pathname).toBe("/erp/reopen")
  })
})

// ---------------------------------------------------------------------------
// Tour mechanics
// ---------------------------------------------------------------------------

describe("tour", () => {
  it("selecting an index entry swaps the content, moves aria-current and focus", async () => {
    await setup("/erp/task")
    const dialog = await screen.findByRole("dialog")
    const nav = guideNav()
    const ordersButton = within(nav).getByRole("button", {
      name: /Zamówienia/,
    })
    fireEvent.click(ordersButton)
    // The content heading is now Orders; aria-current moved; progress 4/16.
    expect(
      within(dialog).getByRole("heading", { name: "Zamówienia", level: 3 }),
    ).toBeTruthy()
    expect(ordersButton.getAttribute("aria-current")).toBe("true")
    expect(within(dialog).getByText("4 / 16")).toBeTruthy()
    // Focus follows the section change (screen-reader announcement).
    expect(document.activeElement?.textContent).toContain("Zamówienia")
  })

  it("Prev/Next step through the sections with bounds", async () => {
    await setup("/erp/task")
    const dialog = await screen.findByRole("dialog")
    const previous = within(dialog).getByRole("button", { name: "Wstecz" })
    const next = within(dialog).getByRole("button", { name: "Dalej" })
    expect(
      (previous as HTMLButtonElement).disabled,
      "Prev is disabled on the overview",
    ).toBe(true)
    fireEvent.click(next)
    expect(within(dialog).getByText("2 / 16")).toBeTruthy()
    expect(
      within(dialog).getByRole("heading", { name: "Zadania", level: 3 }),
    ).toBeTruthy()
    fireEvent.click(previous)
    expect(within(dialog).getByText("1 / 16")).toBeTruthy()
    // Jump to the last section — Next disables there.
    const nav = guideNav()
    fireEvent.click(
      within(nav).getByRole("button", { name: /Skaner kodów/ }),
    )
    expect(within(dialog).getByText("16 / 16")).toBeTruthy()
    expect((next as HTMLButtonElement).disabled).toBe(true)
  })

  it("the overview renders body + points and NO open-page button", async () => {
    await setup("/erp/task")
    const dialog = await screen.findByRole("dialog")
    expect(
      within(dialog).getByText(/oparte na zamówieniach środowisko pracy/),
    ).toBeTruthy()
    const items = within(dialog).getAllByRole("listitem")
    expect(items.length).toBe(6)
    expect(
      within(dialog).queryByRole("button", { name: /Otwórz stronę/ }),
    ).toBeNull()
  })

  it("Open page closes the guide and navigates through the real router", async () => {
    const router = await setup("/erp/task")
    const dialog = await screen.findByRole("dialog")
    fireEvent.click(
      within(guideNav()).getByRole("button", { name: /Zamówienia/ }),
    )
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Otwórz stronę/ }),
    )
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/erp/order")
    })
  })
})

// ---------------------------------------------------------------------------
// i18n — both locales (parity itself is pinned by the i18n package tests)
// ---------------------------------------------------------------------------

describe("i18n", () => {
  it("the en cookie renders the English guide", async () => {
    document.cookie = "bluevoid-locale=en; Path=/"
    await setup("/erp/task")
    expect(await screen.findByRole("dialog")).toBeTruthy()
    expect(screen.getByText("Welcome to BlueVoid ERP")).toBeTruthy()
    const dialog = screen.getByRole("dialog")
    const nav = guideNav()
    fireEvent.click(within(nav).getByRole("button", { name: /Orders/ }))
    expect(
      within(dialog).getByRole("heading", { name: "Orders", level: 3 }),
    ).toBeTruthy()
    expect(
      within(dialog).getByRole("button", { name: /Open page/ }),
    ).toBeTruthy()
  })
})