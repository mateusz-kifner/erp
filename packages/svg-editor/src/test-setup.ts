// Test-environment setup for @bluevoid/svg-editor's vitest run. PC33 moved
// the editor's UI tests here from apps/web; this file mirrors
// apps/web/src/test-setup.ts (which stays for the app's remaining tests) —
// the repo's per-suite setup pattern (packages/ui keeps its own copy too).
// The app copy's TanStack-Router `window.scrollTo` stub (its 6.9 addition)
// is deliberately NOT copied: the editor surface has no router.

// React 19's `act()` requires this flag. @testing-library/react sets it
// too, but being explicit keeps the setup honest if RTL's behaviour ever
// changes.
const actEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}

actEnvironment.IS_REACT_ACT_ENVIRONMENT = true

// SvgCanvas calls setPointerCapture/hasPointerCapture/releasePointerCapture
// during pointer gestures; jsdom's Element implements none of them.
// Stub-only-when-missing (getScreenCTM is NOT stubbed — its matrix is
// per-test gesture state, stubbed in SvgCanvas.test.tsx instead).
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

// Radix Select (the canvas-size preset control) calls scrollIntoView on the
// selected/visible item; jsdom ships none. Stub-only-when-missing, mirroring
// apps/web's copy — arrow function on purpose so `this` stays unbound.
if (
  typeof window !== "undefined" &&
  typeof window.HTMLElement !== "undefined" &&
  typeof window.HTMLElement.prototype.scrollIntoView !== "function"
) {
  window.HTMLElement.prototype.scrollIntoView = (): void => {}
}

// The properties panel's color popovers go through Radix Popover →
// @radix-ui/react-use-size, which measures the content with a
// ResizeObserver; jsdom ships none. Stub-only-when-missing.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
}