// jsdom environment for the registry smoke test — mirrors packages/ui's
// setup plus the two extra stubs the full page set needs (matchMedia for
// the sidebar's useIsMobile).
//
// React 19's `act()` requires this flag. @testing-library/react sets it too,
// but being explicit keeps the setup honest if RTL's behaviour ever changes.
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

// cmdk (Command) and embla (Carousel) measure their content; jsdom ships no
// ResizeObserver. cmdk also calls scrollIntoView on the selected item.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver
}

if (
  typeof window !== "undefined" &&
  typeof window.HTMLElement !== "undefined" &&
  typeof window.HTMLElement.prototype.scrollIntoView !== "function"
) {
  window.HTMLElement.prototype.scrollIntoView = function () {}
}

// embla (Carousel) observes slides; jsdom ships no IntersectionObserver.
if (typeof globalThis.IntersectionObserver === "undefined") {
  globalThis.IntersectionObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): [] {
      return []
    }
    root = null
    rootMargin = ""
    thresholds: [] = []
  } as unknown as typeof IntersectionObserver
}

// useIsMobile (sidebar) queries a media query; jsdom ships no matchMedia.
if (typeof window !== "undefined" && typeof window.matchMedia === "undefined") {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}