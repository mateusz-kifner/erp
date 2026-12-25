// jsdom environment for the @bluevoid/web tests (step 6.8, stage S5 — the
// first app-level runner; pattern: packages/ui/src/test-setup.ts).
//
// React 19's `act()` requires this flag. @testing-library/react sets it
// too, but being explicit keeps the setup honest if RTL's behaviour ever
// changes.
//
// The browser-API stubs in packages/ui's setup serve ITS radix / embla /
// cmdk component tests; the editor surface uses none of them (yet), so
// they are deliberately NOT copied here. Whoever needs one (S6+ DOM-level
// tests) adds the stub when it is needed, mirroring that file.
const actEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}

actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

// ---------------------------------------------------------------------------
// S6 addition (the "adds the stub when it is needed" moment): SvgCanvas
// calls setPointerCapture/hasPointerCapture/releasePointerCapture during
// pointer gestures; jsdom's Element implements none of them. Stub-only-
// when-missing, copied from packages/ui/src/test-setup.ts. (getScreenCTM
// is NOT stubbed here — its matrix is per-test gesture state, stubbed in
// SvgCanvas.test.tsx instead.)
// ---------------------------------------------------------------------------

if (
  typeof window !== "undefined" &&
  typeof window.Element !== "undefined" &&
  typeof (window.Element.prototype as { hasPointerCapture?: unknown })
    .hasPointerCapture !== "function"
) {
  const proto = window.Element.prototype as Element & {
    hasPointerCapture: (id: number) => boolean
    setPointerCapture: (id: number) => void
    releasePointerCapture: (id: number) => void
  }
  proto.hasPointerCapture = (): boolean => false
  proto.setPointerCapture = (): void => {}
  proto.releasePointerCapture = (): void => {}
}

// ---------------------------------------------------------------------------
// S7 addition: Radix Select (the canvas-size preset control) calls
// scrollIntoView on the selected/visible item; jsdom ships none.
// Stub-only-when-missing, mirroring packages/ui/src/test-setup.ts — arrow
// function on purpose so `this` stays unbound (the same stage-2 fix that
// file records).
// ---------------------------------------------------------------------------

if (
  typeof window !== "undefined" &&
  typeof window.HTMLElement !== "undefined" &&
  typeof window.HTMLElement.prototype.scrollIntoView !== "function"
) {
  window.HTMLElement.prototype.scrollIntoView = (): void => {}
}

// ---------------------------------------------------------------------------
// S8 addition: the properties panel's color popovers go through Radix
// Popover → @radix-ui/react-use-size, which measures the content with a
// ResizeObserver; jsdom ships none. Stub-only-when-missing, copied from
// packages/ui/src/test-setup.ts (the same "adds the stub when it is needed"
// rule this file records).
// ---------------------------------------------------------------------------

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
}

// ---------------------------------------------------------------------------
// 6.9 addition: TanStack Router's scroll restoration calls window.scrollTo
// on every navigation (the provider tests drive a real router); jsdom ships
// scrollTo as a "not implemented" logger, so every navigation spams
// console errors. Overridden UNCONDITIONALLY (jsdom defines it — the
// stub-only-when-missing rule cannot detect a logging stub) — a no-op is
// the honest test-environment behavior.
// ---------------------------------------------------------------------------

if (typeof window !== "undefined") {
  window.scrollTo = (): void => {}
}
