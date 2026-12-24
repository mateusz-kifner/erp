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
