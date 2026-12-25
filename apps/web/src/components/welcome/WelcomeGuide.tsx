// WelcomeGuide.tsx — the 6.6 guided welcome: the app's explanation + a
// step-by-step section-by-section tour, in ONE re-openable dialog (the
// kickoff's suggested form, adopted: first-run overlay AND persistent
// reference surface are the same component — the header/settings entries
// re-open exactly what first run showed).
//
// Built on the app-local @/components/ui primitives (Dialog, Button) — the
// post-sweep set; Kbd is NOT used here (the guide NAMES shortcuts in prose;
// the "?" cheat-sheet owns the key-cluster rendering). oklch/Tailwind-4
// tokens only (bg-accent / text-muted-foreground / border), dark+light for
// free.
//
// Recorded 6.6 judgments (operator asleep — best judgment, undoable):
//   - LAYOUT: index (left, vertical at md+; horizontal scroll chips on
//     mobile) + content pane (scrollable) + footer (Skip / progress /
//     Prev-Next). The dialog is `h-[85vh] max-w-3xl p-0` with its own
//     header/footer bands — the guide is a document surface, not a form.
//   - NEVER MODAL-LOCKED: the kickoff's rule reads as "no forced flow" —
//     every path out is one keystroke/click (X, Esc via Radix, the Skip
//     button), the tour has no required steps, and the gate never re-fires
//     (welcomeGate.ts). Radix's focus trap is the standard dialog behavior
//     the whole app already ships with (the "?" cheat-sheet, the Add
//     modals).
//   - REOPEN STARTS AT THE OVERVIEW: predictable for a reference surface;
//     resuming mid-tour would need a second persisted key for no real gain.
//   - OPEN PAGE CLOSES THE GUIDE: the 6.9 GOTO precedent ("the overlay
//     never outlives the navigation it triggered").
//   - FOCUS: the section heading takes focus on every section change
//     (tabIndex={-1}) so screen readers announce the new section after the
//     dialog's title/description; Radix owns the trap + Escape.
import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "@bluevoid/i18n"
import { useNavigate } from "@tanstack/react-router"
import { IconArrowRight } from "@tabler/icons-react"

import Button from "@/components/ui/Button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/Dialog"
import { cn } from "@/utils/cn"

import { WELCOME_SECTIONS, type WelcomeSection } from "./welcomeData"

interface WelcomeGuideProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function WelcomeGuide({ open, onOpenChange }: WelcomeGuideProps) {
  const t = useTranslation()
  const navigate = useNavigate()
  const [sectionIndex, setSectionIndex] = useState(0)
  const headingRef = useRef<HTMLHeadingElement>(null)

  // Re-open starts at the overview (recorded above).
  useEffect(() => {
    if (open) setSectionIndex(0)
  }, [open])

  // Section changes move focus to the heading (a11y announcement).
  useEffect(() => {
    if (!open) return
    headingRef.current?.focus()
  }, [open, sectionIndex])

  // Clamped so the index can never leave the table (the `!` is the
  // noUncheckedIndexedAccess counterpart — the codebase's established
  // pattern, e.g. ColorSwatches/flags.ts).
  const section: WelcomeSection =
    WELCOME_SECTIONS[
      Math.min(Math.max(sectionIndex, 0), WELCOME_SECTIONS.length - 1)
    ]!

  const select = useCallback((index: number) => {
    setSectionIndex(
      Math.min(Math.max(index, 0), WELCOME_SECTIONS.length - 1),
    )
  }, [])

  const openPage = useCallback(() => {
    const target = section.kind === "page" ? section.href : null
    onOpenChange(false)
    if (target !== null) void navigate({ href: target })
  }, [section, onOpenChange, navigate])

  const lastIndex = WELCOME_SECTIONS.length - 1

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[85vh] w-full max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:rounded-lg">
        {/* Header band — the Radix-required Title + Description (the
            subtitle), with pr-12 clearing the primitive's close X. */}
        <div className="flex flex-col gap-1 border-b p-4 pr-12">
          <DialogTitle>{t.welcome.title}</DialogTitle>
          <DialogDescription>{t.welcome.subtitle}</DialogDescription>
        </div>

        {/* Body: index + content. Mobile: the index is a horizontal chip
            row above the content; md+: a vertical rail. */}
        <div className="grid min-h-0 flex-1 grid-rows-[auto,1fr] md:grid-cols-[13rem,1fr] md:grid-rows-1">
          <nav
            aria-label={t.welcome.sections_label}
            className="flex gap-1 overflow-x-auto border-b p-2 md:flex-col md:overflow-x-visible md:overflow-y-auto md:border-b-0 md:border-r"
          >
            {WELCOME_SECTIONS.map((entry, index) => {
              const active = index === sectionIndex
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  onClick={() => select(index)}
                  className={cn(
                    "flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm whitespace-nowrap transition-colors md:shrink",
                    active
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                >
                  <entry.Icon className="h-4 w-4 shrink-0" aria-hidden />
                  {entry.title(t)}
                </button>
              )
            })}
          </nav>

          <div className="min-h-0 overflow-y-auto p-4 md:p-6">
            <h3
              ref={headingRef}
              tabIndex={-1}
              className="text-base font-semibold outline-none"
            >
              {section.title(t)}
            </h3>
            {section.kind === "overview" ? (
              <div className="mt-2 flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">
                  {section.body(t)}
                </p>
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
                  {section.points(t).map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="mt-2 flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">
                  {section.description(t)}
                </p>
                <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
                  {section.actions(t).map((action) => (
                    <li key={action}>{action}</li>
                  ))}
                </ul>
                {section.href !== null && (
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      rightSection={<IconArrowRight className="h-4 w-4" />}
                      onClick={openPage}
                    >
                      {t.welcome.open_page}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer band: Skip (the never-blocked exit) / progress / Prev+Next. */}
        <div className="flex items-center justify-between gap-2 border-t p-3">
          <Button variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            {t.welcome.skip}
          </Button>
          <span className="text-xs text-muted-foreground">
            {sectionIndex + 1} / {WELCOME_SECTIONS.length}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={sectionIndex === 0}
              onClick={() => select(sectionIndex - 1)}
            >
              {t.welcome.previous}
            </Button>
            <Button
              size="sm"
              disabled={sectionIndex === lastIndex}
              onClick={() => select(sectionIndex + 1)}
            >
              {t.welcome.next}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}