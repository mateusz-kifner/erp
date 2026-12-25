// ShortcutsHelpDialog.tsx — the discoverability surface for TODO 6.9 (the
// "?" cheat-sheet): every active app-wide binding, listed by name. Built
// with the app-local @/components/ui Dialog primitives (the kickoff's
// requirement) and @bluevoid/i18n strings (en+pl — the APP convention for
// new user-visible strings; the SVG editor's English-only exemption was an
// operator decision scoped to that program — recorded in the 6.9 report).
//
// Single source: the navigation rows render NAVIGATION_TARGETS (the same
// table the matcher navigates by — digit, href, i18n label), so the dialog
// can never drift from the bindings. The action rows mirror the matcher's
// remaining set: Alt+N (the page-composed "new" command), the search pair
// (the Header's pre-existing Ctrl+K — mantine useHotkeys, untouched — plus
// the new "/" alias), "?" (toggle this dialog) and Esc (close, Radix's).
//
// a11y: Radix's Title + Description requirement is satisfied by a visible
// DialogDescription (the typing note — honest and useful where the sr-only
// workaround would hide it); every row is text (no icon-only controls).
import { useTranslation } from "@bluevoid/i18n"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/Dialog"
import { Kbd, KbdGroup } from "@/components/ui/Kbd"

import { NAVIGATION_TARGETS } from "./shortcuts"

import { useShortcutsSections } from "./ShortcutsProvider"

interface ShortcutsHelpDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** One binding row: the key cluster on the left, the action name right. */
function ShortcutRow({
  keys,
  label,
}: {
  keys: readonly string[]
  label: string
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-1">
      <span className="flex items-center gap-1">
        {/* 6.5 B4 (plan C5): the hand-rolled <kbd> becomes the Kbd
            primitive (+ its KbdGroup wrapper) — recorded delta (plan
            §7.4): h-6 min-w-6 rounded border font-mono text-[11px] →
            the upstream Kbd look (h-5 min-w-5 rounded-sm font-sans
            text-xs). KbdGroup renders a <kbd> upstream — kept verbatim
            per the §6.3 rule-6 adaptation (the nested kbd is inert
            display markup, recorded in B1). */}
        <KbdGroup>
          {keys.map((key) => (
            <Kbd key={key}>{key}</Kbd>
          ))}
        </KbdGroup>
      </span>
      <span className="text-right text-sm">{label}</span>
    </div>
  )
}

function SectionHeading({ children }: { children: string }) {
  return (
    <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
      {children}
    </h3>
  )
}

export function ShortcutsHelpDialog({
  open,
  onOpenChange,
}: ShortcutsHelpDialogProps) {
  const t = useTranslation()
  const sections = useShortcutsSections()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t.shortcuts.title}</DialogTitle>
          <DialogDescription>{t.shortcuts.typing_note}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div>
            <SectionHeading>{t.shortcuts.navigation}</SectionHeading>
            {NAVIGATION_TARGETS.map((target) => (
              <ShortcutRow
                key={target.href}
                keys={[`Alt+${target.digit}`]}
                label={target.label(t)}
              />
            ))}
          </div>
          <div className="flex flex-col">
            <div>
              <SectionHeading>{t.shortcuts.actions}</SectionHeading>
              <ShortcutRow keys={["Alt+N"]} label={t.shortcuts.new_element} />
              <ShortcutRow keys={["Ctrl+K", "/"]} label={t.search} />
              <ShortcutRow keys={["?"]} label={t.shortcuts.show_help} />
              <ShortcutRow keys={["Esc"]} label={t.close} />
            </div>
            <p className="mt-auto pt-4 text-xs text-muted-foreground">
              {t.shortcuts.scoped_note}
            </p>
          </div>
        </div>
        {/* Page-scoped sections (step 6.4 S14): a mounted page contributes
            its binding table here — the app layer's rows above stay the
            single source for the app-wide keys. */}
        {sections.map(({ id, section }) => (
          <div key={id} className="mt-6">
            <SectionHeading>{section.label(t)}</SectionHeading>
            <div className="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
              {section.rows.map((row) => (
                <ShortcutRow
                  key={row.keys.join("+")}
                  keys={row.keys}
                  label={row.label(t)}
                />
              ))}
            </div>
          </div>
        ))}
      </DialogContent>
    </Dialog>
  )
}
