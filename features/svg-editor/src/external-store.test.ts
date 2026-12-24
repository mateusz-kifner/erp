// Durable unit tests for the version-cached external store (step 6.8 spike,
// kept per the plan §"staging" S0 disposition). These pin the semantics the
// useSyncExternalStore bridge in apps/web relies on:
//   - snapshot caching (the infinite-loop pitfall's store-side half),
//   - subscribe/notify/unsubscribe,
//   - the pinned server snapshot (SSR/hydration determinism).
// The React-side proof (naive uncached getter looping vs the memoized hook)
// was run as a throwaway spike route against the real dev + production
// bundles; its evidence lives in /home/tyfon/ERP_ARTIFACTS/step6-svg-plan-report.md.
import { describe, expect, it, vi } from "vitest";

import { createExternalStore } from "./external-store";

interface SpikeState {
  tick: number;
  pointer: { x: number; y: number };
}

const initialState = (): SpikeState => ({ tick: 0, pointer: { x: 0, y: 0 } });

describe("createExternalStore — snapshot caching (the useSyncExternalStore contract)", () => {
  it("getSnapshot returns the identical reference across repeated calls with no commit", () => {
    const store = createExternalStore(initialState());
    // The classic pitfall: an uncached getter allocates per call, React's
    // consistency check sees a phantom change, and the render loops forever.
    // A cached store must NEVER do that — identity is the change signal.
    const a = store.getSnapshot();
    const b = store.getSnapshot();
    const c = store.getSnapshot();
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it("a committed set produces exactly one new reference (one version)", () => {
    const store = createExternalStore(initialState());
    const before = store.getSnapshot();
    store.set((s) => ({ ...s, tick: s.tick + 1 }));
    const after = store.getSnapshot();
    expect(after).not.toBe(before);
    expect(after.tick).toBe(1);
    // And the new reference is itself cached: repeated reads are stable.
    expect(store.getSnapshot()).toBe(after);
  });

  it("committing the current reference is a no-op: no version bump, no notify", () => {
    const store = createExternalStore(initialState());
    const listener = vi.fn();
    store.subscribe(listener);
    const before = store.getSnapshot();
    store.set(before);
    store.set((s) => s); // updater returning the current snapshot
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
  });

  it("updater form derives from the latest committed snapshot", () => {
    const store = createExternalStore(initialState());
    store.set((s) => ({ ...s, tick: 1 }));
    store.set((s) => ({ ...s, tick: s.tick + 1 }));
    expect(store.getSnapshot().tick).toBe(2);
  });
});

describe("createExternalStore — subscribe / notify", () => {
  it("notifies every listener exactly once per committed set", () => {
    const store = createExternalStore(initialState());
    const a = vi.fn();
    const b = vi.fn();
    store.subscribe(a);
    store.subscribe(b);
    expect(store.getListenerCount()).toBe(2);
    store.set((s) => ({ ...s, tick: s.tick + 1 }));
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it("unsubscribe stops notifications; double-unsubscribe is safe", () => {
    const store = createExternalStore(initialState());
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    unsubscribe();
    expect(store.getListenerCount()).toBe(0);
    store.set((s) => ({ ...s, tick: 1 }));
    expect(listener).not.toHaveBeenCalled();
  });

  it("a listener unsubscribing DURING notification does not break the pass", () => {
    const store = createExternalStore(initialState());
    const second = vi.fn();
    let unsubFirst = (): void => {};
    let unsubSecond = (): void => {};
    // The first listener tears both subscriptions down mid-notify.
    unsubFirst = store.subscribe(() => {
      unsubFirst();
      unsubSecond();
    });
    unsubSecond = store.subscribe(second);
    store.set((s) => ({ ...s, tick: 1 }));
    // second was removed mid-notify; the in-flight pass still delivered it
    // (copy-before-iterate), the NEXT pass must not — and the set survived
    // iteration without breaking.
    expect(second).toHaveBeenCalledTimes(1);
    store.set((s) => ({ ...s, tick: 2 }));
    expect(second).toHaveBeenCalledTimes(1);
    expect(store.getListenerCount()).toBe(0);
  });

  it("two stores are independent instances (no shared state or listeners)", () => {
    const a = createExternalStore(initialState());
    const b = createExternalStore(initialState());
    const listener = vi.fn();
    a.subscribe(listener);
    b.set((s) => ({ ...s, tick: 5 }));
    expect(a.getSnapshot().tick).toBe(0);
    expect(b.getSnapshot().tick).toBe(5);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe("createExternalStore — pinned server snapshot (SSR / hydration)", () => {
  it("getServerSnapshot keeps the creation-time state across client commits", () => {
    const store = createExternalStore(initialState());
    const server = store.getServerSnapshot();
    store.set((s) => ({ ...s, tick: 99, pointer: { x: 3, y: 4 } }));
    // The server/hydration render must observe the deterministic initial
    // state no matter what the client did post-hydration — that identity
    // is what keeps SSR markup and the hydration pass in agreement.
    expect(store.getServerSnapshot()).toBe(server);
    expect(server.tick).toBe(0);
    expect(store.getSnapshot().tick).toBe(99);
  });

  it("a freshly created store (per-request / per-mount factory) starts clean", () => {
    const first = createExternalStore(initialState());
    first.set((s) => ({ ...s, tick: 7 }));
    // Factories, not module singletons: the next request/mount gets the
    // deterministic initial state again.
    const second = createExternalStore(initialState());
    expect(second.getSnapshot().tick).toBe(0);
    expect(second.getServerSnapshot()).toBe(second.getSnapshot());
  });
});