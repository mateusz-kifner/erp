// WelcomeGuideProvider.tsx — the 6.6 seam: the first-run trigger + the
// open() handle the entry points (Header button, Settings button) compose
// against. The ShortcutsProvider (6.9) is the pattern source: ONE provider
// mounted in the /erp FULL-chrome branch (routes/erp.tsx) — the ?no-ui=1
// focused-window popups get no guide and the hook no-ops without it.
//
// Recorded 6.6 judgments (operator asleep — best judgment, undoable):
//   - FIRST-RUN TRIGGER: a client-only mount effect reads the gate
//     (welcomeGate.ts) — the SSR markup never depends on storage (no
//     hydration mismatch; the 6.7 bar). First run = no `bluevoid-welcome-
//     seen` key → the guide auto-opens over the landing page.
//   - SEEN-ON-DISMISSAL: EVERY close path (X / Esc / Skip) writes the flag
//     — a visitor who waves it away is "seen"; the manual entries never
//     consult the gate, so the guide is re-openable forever.
//   - HOOK POSTURE: `useWelcomeGuide()` outside a provider returns a stable
//     no-op (the useAppShortcut precedent) — entries compose in without
//     conditionals.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react"

import { WelcomeGuide } from "./WelcomeGuide"
import {
  browserWelcomeStorage,
  hasSeenWelcome,
  markWelcomeSeen,
} from "./welcomeGate"

interface WelcomeGuideContextValue {
  /** Open the guide (the manual entries; never touches the seen flag). */
  open: () => void
}

const NO_OP: WelcomeGuideContextValue = { open: () => {} }

const WelcomeGuideContext = createContext<WelcomeGuideContextValue | null>(
  null,
)

/**
 * The guide's open() handle for entry points. NO-OP without a provider
 * (?no-ui popups) — same posture as useAppShortcut (6.9).
 */
export function useWelcomeGuide(): WelcomeGuideContextValue {
  return useContext(WelcomeGuideContext) ?? NO_OP
}

export function WelcomeGuideProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)

  // First-run trigger — client-only (the SSR markup never reads storage).
  useEffect(() => {
    if (!hasSeenWelcome(browserWelcomeStorage())) setOpen(true)
  }, [])

  const handleOpenChange = useCallback((next: boolean) => {
    setOpen(next)
    if (!next) markWelcomeSeen(browserWelcomeStorage())
  }, [])

  const ctx = useMemo<WelcomeGuideContextValue>(
    () => ({ open: () => handleOpenChange(true) }),
    [handleOpenChange],
  )

  return (
    <WelcomeGuideContext.Provider value={ctx}>
      {children}
      <WelcomeGuide open={open} onOpenChange={handleOpenChange} />
    </WelcomeGuideContext.Provider>
  )
}