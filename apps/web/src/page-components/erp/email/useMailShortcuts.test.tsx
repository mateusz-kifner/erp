// useMailShortcuts.test.tsx — the DOM-guard seam of ./useMailShortcuts
// (step 6.4 S14). The PURE matcher's coexistence matrix lives in
// mailShortcuts.test.ts; THIS file pins the seam's behaviour around the
// document CAPTURE listener:
//
// - a bare bound key reaches the layer (handler fires, event consumed),
// - an OPEN menu/listbox layer stands the layer down — the S14 dev-run
//   finding: Radix closes the bulk bar's "Move to…" dropdown on Escape,
//   but the keydown still bubbles to this listener; without the guard that
//   very Escape ALSO cleared the selection behind the menu (the bar
//   unmounted mid-flow),
// - an open dialog stands the layer down too (the pre-existing guard,
//   pinned here so the selector's growth can't drop it),
// - consume discipline: a key with no registered handler passes through
//   untouched (no preventDefault).
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { useMailShortcuts, type MailShortcutHandlers } from "./useMailShortcuts"

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const LAYER_FIXTURES: HTMLElement[] = []

/** A stand-in Radix overlay: the guard matches on role + data-state only. */
function mountLayer(attrs: Record<string, string>): void {
  const el = document.createElement("div")
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  document.body.appendChild(el)
  LAYER_FIXTURES.push(el)
}

function press(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  document.body.dispatchEvent(event)
  return event
}

function mount(handlers: MailShortcutHandlers): void {
  function Probe() {
    useMailShortcuts(handlers)
    return null
  }
  render(<Probe />)
}

afterEach(() => {
  cleanup()
  for (const el of LAYER_FIXTURES.splice(0)) el.remove()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("useMailShortcuts — the DOM-guard seam (S14)", () => {
  it("a bare Esc reaches the layer: clear fires and the event is consumed", () => {
    const clear = vi.fn()
    mount({ clear })
    const event = press("Escape")
    expect(clear).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it("an open menu layer stands the layer down (the dev-run Escape bug)", () => {
    const clear = vi.fn()
    mount({ clear })
    mountLayer({ role: "menu", "data-state": "open" })
    const event = press("Escape")
    expect(clear).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it("an open listbox layer stands the layer down", () => {
    const toggleSelect = vi.fn()
    mount({ toggleSelect })
    mountLayer({ role: "listbox", "data-state": "open" })
    const event = press("x")
    expect(toggleSelect).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(false)
  })

  it("an open dialog layer stands the layer down (pre-existing guard)", () => {
    const down = vi.fn()
    mount({ down })
    mountLayer({ role: "dialog", "data-state": "open" })
    press("j")
    expect(down).not.toHaveBeenCalled()
  })

  it("a key with no registered handler passes through untouched", () => {
    mount({})
    const event = press("j")
    expect(event.defaultPrevented).toBe(false)
  })
})
