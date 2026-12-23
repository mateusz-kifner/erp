// jsdom environment for the @bluevoid/ui behavior tests.
//
// React 19's `act()` requires this flag. @testing-library/react sets it too,
// but being explicit keeps the setup honest if RTL's behaviour ever changes.
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

// ---------------------------------------------------------------------------
// Browser APIs jsdom does not ship, stubbed only when genuinely missing so
// the stubs never mask a real implementation. Mirrors packages/test-pages'
// setup plus the pointer-capture trio radix (Select et al.) expects.
// ---------------------------------------------------------------------------

// cmdk (Command/MultiSelect) measures its list content; jsdom ships no
// ResizeObserver. cmdk also calls scrollIntoView on the selected item.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
}

if (
  typeof window !== "undefined" &&
  typeof window.HTMLElement !== "undefined" &&
  typeof window.HTMLElement.prototype.scrollIntoView !== "function"
) {
  // Arrow function on purpose: `this` must stay unbound for jsdom (the
  // stage-2 fix in packages/test-pages — a method shorthand broke it).
  window.HTMLElement.prototype.scrollIntoView = (): void => {};
}

// embla (Carousel) observes slides; jsdom ships no IntersectionObserver.
if (typeof globalThis.IntersectionObserver === "undefined") {
  globalThis.IntersectionObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): [] {
      return [];
    }
    root = null;
    rootMargin = "";
    thresholds: [] = [];
  } as unknown as typeof IntersectionObserver;
}

// useIsMobile (sidebar) and sonner query media queries; jsdom ships no
// matchMedia. Defaults to "no preference" — tests that need a specific
// answer stub window.matchMedia themselves.
if (typeof window !== "undefined" && typeof window.matchMedia === "undefined") {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: (): void => {},
    removeEventListener: (): void => {},
    addListener: (): void => {},
    removeListener: (): void => {},
    dispatchEvent: (): boolean => false,
  })) as unknown as typeof window.matchMedia;
}

// Radix Select (and a few other pointer-capture users) call
// setPointerCapture/releasePointerCapture/hasPointerCapture; jsdom's
// Element implements none of them.
if (
  typeof window !== "undefined" &&
  typeof window.Element !== "undefined" &&
  typeof (window.Element.prototype as { hasPointerCapture?: unknown })
    .hasPointerCapture !== "function"
) {
  const proto = window.Element.prototype as Element & {
    hasPointerCapture(id: number): boolean;
    setPointerCapture(id: number): void;
    releasePointerCapture(id: number): void;
  };
  proto.hasPointerCapture = (): boolean => false;
  proto.setPointerCapture = (): void => {};
  proto.releasePointerCapture = (): void => {};
}

// input-otp positions its fake caret with document.elementFromPoint (via
// setTimeout); jsdom ships no elementFromPoint, and the resulting unhandled
// exception would fail the run. jsdom has no layout engine, so a null
// answer (nothing at that point) is the honest stub.
if (
  typeof document !== "undefined" &&
  typeof document.elementFromPoint !== "function"
) {
  (document as Document & { elementFromPoint?: unknown }).elementFromPoint =
    (): Element | null => null;
}
