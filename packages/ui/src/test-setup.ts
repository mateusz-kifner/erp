// React 19's `act()` requires this flag. @testing-library/react sets it too,
// but being explicit keeps the setup honest if RTL's behaviour ever changes.
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;

// cmdk (Command) measures its list content; jsdom ships no ResizeObserver.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
}