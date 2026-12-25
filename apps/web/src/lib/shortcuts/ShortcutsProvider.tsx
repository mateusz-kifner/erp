// ShortcutsProvider.tsx — the APP-WIDE shortcut layer (TODO 6.9, operator-
// requested 2026-12-25): ONE document-level listener + a per-page command
// registry, composed into the /erp shell (routes/erp.tsx, LayoutERP branch
// only — the ?no-ui=1 focused-window popups carry no chrome and get no
// bindings; useAppShortcut no-ops without a provider).
//
// The architecture follows the SVG editor's precedent (its shortcuts.ts is
// the model): the PURE matcher lives in ./shortcuts (typing guard, modifier
// hygiene, coexistence rules — unit-testable without React); THIS file is
// the thin React seam — the document listener, the command registry, the
// router navigation, and the cheat-sheet dialog state.
//
// Recorded 6.9 judgments (operator asleep — best judgment, undoable; all in
// the commit bodies):
//   - DOCUMENT-level BUBBLE listener (not capture): the editor's canvas chain
//     (React onKeyDown at the app root) and any page handler run BEFORE this
//     listener; the matcher's defaultPrevented check then stands this layer
//     down whenever another consumer already took the key. First-consumer
//     wins — the coexistence proof with the editor is a unit test.
//   - GOTO navigates via the router and CLOSES the cheat-sheet if open (the
//     overlay never outlives the navigation it triggered). Navigating to the
//     section you are already on is a no-op (no redundant loader run).
//   - COMMANDS ("new", "search") fire ONLY when the current page registered
//     a handler; an unregistered command passes the key through untouched
//     (no preventDefault) — Alt+N on a page without a create action does
//     nothing, which is the honest minimal-set behavior.
//   - REGISTRY semantics: last registration wins for a duplicate id;
//     unregister removes only the caller's own handler (a later registrant
//     is never clobbered by an earlier page's unmount).
//   - "help" is provider-built-in (never a registered command): "?" toggles
//     the cheat-sheet; the dialog's own Escape/close is Radix's.
//   - The listener preventDefaults ONLY what it acts on (the editor's
//     caller-owns-preventDefault discipline).
//   - i18n: the dialog uses @bluevoid/i18n (en+pl) — the APP convention for
//     new user-visible strings; the SVG editor's English-only exemption was
//     an operator decision scoped to that program (recorded in the 6.9
//     report).
import { useRouter, useNavigate } from "@tanstack/react-router"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import {
  matchAppShortcut,
  type AppCommandId,
  type ScopedShortcutSection,
} from "./shortcuts"
import { ShortcutsHelpDialog } from "./ShortcutsHelpDialog"

/** One registered page-scoped cheat-sheet section (see ./shortcuts). */
export interface RegisteredShortcutSection {
  readonly id: string
  readonly section: ScopedShortcutSection
}

interface ShortcutsContextValue {
  /**
   * Register a command handler for as long as it is returned-cleanup lives;
   * returns the unregister function (the hook's effect cleanup). Last
   * registration wins for a duplicate id.
   */
  register: (id: AppCommandId, handler: () => void) => () => void
  /**
   * Register a page-scoped cheat-sheet SECTION (step 6.4 S14): the same
   * registry semantics as commands — last registration wins for a duplicate
   * id, and the cleanup removes the entry ONLY when it is still the
   * caller's own object (a later registrant is never clobbered by an
   * earlier page's unmount).
   */
  registerSection: (id: string, section: ScopedShortcutSection) => () => void
  /** The live sections, in registration order — the dialog renders them. */
  sections: readonly RegisteredShortcutSection[]
}

const ShortcutsContext = createContext<ShortcutsContextValue | null>(null)

/**
 * Register the current page's handler for one app command ("new" on list
 * pages, "search" in the Header, …). NO-OP without a provider (the ?no-ui
 * popups) — pages compose in without conditionals. The handler is read
 * through a ref, so re-renders never re-register (the effect deps are
 * [provider, id] only).
 */
export function useAppShortcut(id: AppCommandId, handler: () => void): void {
  const ctx = useContext(ShortcutsContext)
  const handlerRef = useRef(handler)
  useEffect(() => {
    handlerRef.current = handler
  })
  useEffect(() => {
    if (ctx === null) return
    const stable = () => handlerRef.current()
    return ctx.register(id, stable)
  }, [ctx, id])
}

/**
 * Contribute a scoped cheat-sheet SECTION to the app-wide "?" dialog while
 * the caller is mounted (step 6.4 S14 — the mail client's binding table
 * registers its rows here; the app layer's own rows stay untouched). Pass
 * `null` to withhold the section (a page that has nothing to show). NO-OP
 * without a provider (?no-ui popups) — same posture as useAppShortcut.
 *
 * `section` should be a stable module-level constant (the registration
 * effect keys on it); an inline object would re-register every render.
 */
export function useScopedShortcutSection(
  id: string,
  section: ScopedShortcutSection | null
): void {
  const ctx = useContext(ShortcutsContext)
  // The context goes through a REF on purpose: `sections` is provider
  // RENDER state, so every registration mints a new context value — with
  // `ctx` in the effect deps the cleanup + re-registration would fire on
  // the provider's OWN state change and loop forever (the ref keys the
  // effect on [id, section] only; the caller's module-constant section
  // keeps that pair stable, the documented contract).
  const ctxRef = useRef(ctx)
  useEffect(() => {
    ctxRef.current = ctx
  })
  useEffect(() => {
    if (ctxRef.current === null || section === null) return
    return ctxRef.current.registerSection(id, section)
  }, [id, section])
}

/**
 * The live registered sections for the cheat-sheet dialog (empty without a
 * provider). Internal seam: the dialog is rendered INSIDE the provider, so
 * it reads the sections through here rather than a prop drill.
 */
export function useShortcutsSections(): readonly RegisteredShortcutSection[] {
  return useContext(ShortcutsContext)?.sections ?? []
}

export function ShortcutsProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const router = useRouter()
  const [helpOpen, setHelpOpen] = useState(false)

  /** The live command registry — a ref, never render state (handlers fire
   *  from the listener, not from a render pass). */
  const commandsRef = useRef(new Map<AppCommandId, () => void>())

  const register = useCallback((id: AppCommandId, handler: () => void) => {
    commandsRef.current.set(id, handler)
    return () => {
      // Remove ONLY the caller's own handler — a later registrant (the next
      // page) must survive this page's unmount.
      if (commandsRef.current.get(id) === handler) {
        commandsRef.current.delete(id)
      }
    }
  }, [])

  // Page-scoped cheat-sheet sections (step 6.4 S14) — RENDER state (the
  // dialog re-renders on registration), unlike the commands ref.
  const [sections, setSections] = useState<RegisteredShortcutSection[]>([])

  const registerSection = useCallback(
    (id: string, section: ScopedShortcutSection) => {
      // Last registration wins for a duplicate id (the commands' rule) —
      // replace in place so the section keeps its position. Both updaters
      // return `prev` UNCHANGED when there is nothing to do: React bails
      // out on an identical state, which keeps the provider's context
      // value stable (the useScopedShortcutSection ref contract).
      setSections((prev) => {
        const existing = prev.find((entry) => entry.id === id)
        if (existing?.section === section) return prev
        const next = prev.filter((entry) => entry.id !== id)
        return [...next, { id, section }]
      })
      return () => {
        // Remove ONLY the caller's own object — a later registrant under
        // the same id must survive this page's unmount.
        setSections((prev) => {
          const found = prev.some(
            (entry) => entry.id === id && entry.section === section
          )
          if (!found) return prev
          return prev.filter(
            (entry) => !(entry.id === id && entry.section === section)
          )
        })
      }
    },
    []
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const binding = matchAppShortcut(e)
      if (binding === null) return

      if (binding.kind === "goto") {
        // The cheat-sheet never outlives the navigation it triggered.
        setHelpOpen(false)
        // Event-time pathname read (no subscription — the listener is
        // long-lived across renders): already on the section → no-op.
        if (router.state.location.pathname === binding.target.href) return
        e.preventDefault()
        void navigate({ href: binding.target.href })
        return
      }

      if (binding.id === "help") {
        e.preventDefault()
        setHelpOpen((open) => !open)
        return
      }

      // Page-composed commands: fire ONLY when registered, and consume the
      // key only when acted on (unregistered → pass through untouched).
      const handler = commandsRef.current.get(binding.id)
      if (handler === undefined) return
      e.preventDefault()
      handler()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [navigate, router])

  const ctx = useMemo(
    () => ({ register, registerSection, sections }),
    [register, registerSection, sections]
  )

  return (
    <ShortcutsContext.Provider value={ctx}>
      {children}
      <ShortcutsHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </ShortcutsContext.Provider>
  )
}
