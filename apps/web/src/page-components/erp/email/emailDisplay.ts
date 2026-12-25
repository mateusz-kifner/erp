// S12 (step 6.4, plan §4) — shared display helpers for the three-pane
// email client: the account avatar gradient (the navigation entry's own
// email gradient — plan §4.2's per-account tint resolves to the account
// brand color until multi-credential tints land), "Name <addr>" parsing
// for sender initials, and the list/reading date + file-size formats.
//
// dayjs here is @/lib/dayjs (extended once app-wide; erp.tsx syncs its
// locale from the active dictionary), so the formats are localized.
import dayjs from "@/lib/dayjs"

// navigationData.email.gradient — #E8590C → #F08C00 @105deg. Kept as a
// literal because navigationData is a plain component-data module and the
// gradient values are design tokens, not route data.
export const EMAIL_GRADIENT = {
  from: "#E8590C",
  to: "#F08C00",
  deg: 105,
} as const

export const EMAIL_AVATAR_GRADIENT = `linear-gradient(${EMAIL_GRADIENT.deg}deg, ${EMAIL_GRADIENT.from}, ${EMAIL_GRADIENT.to})`

/**
 * The display name of an address header ("Anna Kowalska" <anna@x.pl> ->
 * "Anna Kowalska"; a bare address stays as-is). Legacy stored `from`/`to`
 * as raw header strings (varchar columns) — same parsing the legacy
 * EmailView's `from.text` split gave.
 */
export function senderName(address: string | null | undefined): string {
  if (!address) return ""
  const match = address.match(/^\s*"?([^"<]*)"?\s*<[^>]*>\s*$/)
  const name = match?.[1]?.trim()
  return name && name.length > 0 ? name : address.trim()
}

/** One-or-two-letter initials for the avatar fallback (up to 2 words). */
export function senderInitials(address: string | null | undefined): string {
  const name = senderName(address)
  if (!name) return "?"
  const words = name.split(/\s+/).filter(Boolean)
  if (words.length === 0) return "?"
  const initials = words
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("")
  return initials.toUpperCase()
}

/**
 * List-row date: today -> HH:mm; this year -> "D MMM"; older ->
 * DD.MM.YY (chat's formatChatTime convention, minus the "Today" label —
 * the list column is narrow).
 */
export function formatListDate(value: Date | string | null): string {
  if (!value) return ""
  const date = dayjs(value)
  if (date.isToday()) return date.format("HH:mm")
  if (date.isSame(dayjs(), "year")) return date.format("D MMM")
  return date.format("DD.MM.YY")
}

/**
 * Reading-pane date: full date + time ("L, LT"), plus the relative hint
 * ("3 godziny temu") — the EmailView convention the legacy reading pane
 * showed next to the header.
 */
export function formatReadingDate(value: Date | string | null): string {
  if (!value) return ""
  const date = dayjs(value)
  return `${date.format("L, LT")} · ${date.fromNow()}`
}

/**
 * "1,2 MB" style size. Negative sizes (seeded-file edge: some seeded
 * rows carry placeholder values) render as an empty string rather than
 * "-3 B".
 */
export function formatFileSize(size: number | null | undefined): string {
  if (size === null || size === undefined || size < 0) return ""
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} kB`
  if (size < 1024 * 1024 * 1024)
    return `${(size / (1024 * 1024)).toFixed(1)} MB`
  return `${(size / (1024 * 1024 * 1024)).toFixed(1)} GB`
}