// Version-cached external store — the React-free state primitive under the
// SVG editor (step 6.8; design: docs/svg-editor-plan.md §"store contract").
//
// This module is the spike's proof artifact AND the durable foundation the
// editor store is built on: a plain-TS observable holding immutable state,
// shaped exactly for React's `useSyncExternalStore` (the app's ONLY React
// seam for editor state — apps/web subscribes through it; nothing here
// imports React or touches the DOM).
//
// The contract that makes the bridge safe (the classic useSyncExternalStore
// pitfall, proven both ways in the step-6.8 spike):
//
// 1. CACHED SNAPSHOTS — `getSnapshot()` returns the SAME reference until the
//    next committed `set()`. An uncached getter (a fresh object per call,
//    e.g. `() => ({ ...state })`) makes React's store-consistency check see
//    a "change" on every pass → infinite re-render loop; React 19 dev logs
//    "The result of getSnapshot should be cached to avoid an infinite loop"
//    (react-dom-client.development.js:8512). This store never does that:
//    one commit = one new reference = one "version".
// 2. IMMUTABLE COMMITS — `set()` takes a NEW state value (or an updater
//    returning one). Mutating the previous state in place would break the
//    reference-identity contract above and silently desync subscribers.
// 3. PINNED SERVER SNAPSHOT — `getServerSnapshot()` returns the snapshot
//    captured at store creation, frozen against later client mutations.
//    Stores are created per component instance (factory, never a module
//    singleton — server requests must not share state), so SSR and the
//    hydration render both observe the deterministic initial state: zero
//    hydration mismatches by construction.
// 4. SYNCHRONOUS NOTIFICATION — every committed `set()` notifies listeners
//    synchronously (React 18+ automatic batching coalesces the resulting
//    re-renders). High-frequency gestures (pointermove drag) may want
//    rAF coalescing later; that belongs in the command layer (the single
//    mutation entry point), not here — recorded in the plan §"store
//    contract", deliberately NOT built in v1.
export type StoreListener = () => void;

/**
 * The read side — exactly the trio `useSyncExternalStore(subscribe,
 * getSnapshot, getServerSnapshot)` consumes. Structurally compatible with
 * the React hook's expectations, but React-agnostic on purpose.
 */
export interface ExternalStore<T> {
  /**
   * Current client snapshot. STABLE REFERENCE between commits — callers
   * (React, memoizers, the renderer) may compare it with `===` to detect
   * "nothing changed".
   */
  getSnapshot(): T;
  /**
   * Server/hydration snapshot: the state as of store creation. React uses
   * this for SSR rendering and the hydration pass so client and server
   * agree regardless of post-hydration mutations.
   */
  getServerSnapshot(): T;
  /** Register a change listener; returns its unsubscribe function. */
  subscribe(listener: StoreListener): () => void;
}

/** The write side — the store's own mutation API (commands call `set`). */
export interface WritableExternalStore<T> extends ExternalStore<T> {
  /**
   * Commit an update: new state object (or an updater deriving it from the
   * current snapshot). A no-op commit — updater returns the CURRENT
   * reference — does not bump the version and does not notify.
   */
  set(updater: T | ((previous: T) => T)): void;
  /** Diagnostics/tests: how many listeners are currently subscribed. */
  getListenerCount(): number;
}

/**
 * Create an independent store instance. Never share one store across
 * components unless the state is genuinely global — and never create one
 * at module scope in server-rendered code (per-request state leakage).
 */
export function createExternalStore<T>(initial: T): WritableExternalStore<T> {
  // The creation-time snapshot doubles as the pinned server snapshot:
  // captured ONCE, immune to every later client commit.
  let snapshot = initial;
  const serverSnapshot = snapshot;
  const listeners = new Set<StoreListener>();

  return {
    getSnapshot() {
      return snapshot;
    },
    getServerSnapshot() {
      return serverSnapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set(updater) {
      const next =
        typeof updater === "function"
          ? (updater as (previous: T) => T)(snapshot)
          : updater;
      // Reference-identity no-op guard: committing the same value is not
      // a state change (prevents spurious versions AND spurious renders).
      if (next === snapshot) return;
      snapshot = next;
      // Copy before notify: a listener unsubscribing during notification
      // must not mutate the set being iterated.
      for (const listener of [...listeners]) {
        listener();
      }
    },
    getListenerCount() {
      return listeners.size;
    },
  };
}