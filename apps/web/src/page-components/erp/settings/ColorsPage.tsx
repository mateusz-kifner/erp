// Ported from the legacy `src/pages/erp/settings/colors.tsx` (Next.js
// page) — the theme-token swatch sheet. Route-level extraction.
//
// Port decisions (recorded):
//
// - The legacy swatches read the tokens as `hsl(var(--x))` — the legacy
//   globals.css stored BARE HSL TRIPLES (`--border: 220 13% 91%`) meant
//   to be wrapped in `hsl()`. The new app's styles.css stores FULL
//   colors (`--border: oklch(...)`), so the wrappers are dropped and the
//   swatches read `var(--x)` directly — same visual result, the page's
//   purpose (showing the token values) intact.
// - `bg-black bg-opacity-50` / `bg-white bg-opacity-50` -> Tailwind 4
//   syntax `bg-black/50` / `bg-white/50` (the legacy opacity-modifier
//   classes no longer exist).
// - The legacy `getStaticProps` notFound-in-production guard is not
//   carried: TanStack Start has no static-export lifecycle; the page is
//   a normal (ungated, like legacy) route. Recorded deviation.
// - GATING: legacy had none — faithful.
import { IconMoonStars, IconSun } from "@tabler/icons-react"

import Button from "@/components/ui/Button"
import { useUserContext } from "@/context/userContext"

function ColorsPage() {
  const { toggleTheme, theme } = useUserContext()

  const swatch = (token: string, label: string) => (
    <div
      style={{ backgroundColor: `var(--${token})` }}
      className="h-24 w-48 p-1"
    >
      <span
        className={
          theme === 1 ? "bg-black/50 p-1" : "bg-white/50 p-1"
        }
      >
        {label}
      </span>
    </div>
  )

  const pair = (token: string, label: string) => (
    <div
      style={{
        backgroundColor: `var(--${token})`,
        color: `var(--${token}-foreground)`,
      }}
      className="h-24 w-48 rounded-xl p-1"
    >
      <span className="text-xs">{label}</span>
      <br />
      <span className="text-md">{label}</span>
      <br />
      <span className="text-lg">{label}</span>
    </div>
  )

  return (
    <div className="flex flex-col gap-3">
      <Button
        onClick={toggleTheme}
        size="icon"
        className="fixed right-6 bottom-6 h-14 w-14 rounded-full"
      >
        {theme === 1 ? <IconSun /> : <IconMoonStars />}
      </Button>
      <div className="flex flex-col flex-wrap gap-2 p-2">
        <div className="flex gap-2">
          {swatch("border", "border")}
          {swatch("input", "input")}
          {swatch("ring", "ring")}
        </div>
        <div className="flex gap-2">
          {swatch("background", "background")}
          {swatch("foreground", "foreground")}
        </div>
        <div className="flex gap-2">
          {swatch("primary", "primary")}
          {swatch("primary-foreground", "primary-foreground")}
          {pair("primary", "primary")}
        </div>
        <div className="flex gap-2">
          {swatch("secondary", "secondary")}
          {swatch("secondary-foreground", "secondary-foreground")}
          {pair("secondary", "secondary")}
        </div>
        <div className="flex gap-2">
          {swatch("destructive", "destructive")}
          {swatch("destructive-foreground", "destructive-foreground")}
          {pair("destructive", "destructive")}
        </div>
        <div className="flex gap-2">
          {swatch("muted", "muted")}
          {swatch("muted-foreground", "muted-foreground")}
          {pair("muted", "muted")}
        </div>
        <div className="flex gap-2">
          {swatch("accent", "accent")}
          {swatch("accent-foreground", "accent-foreground")}
          {pair("accent", "accent")}
        </div>
        <div className="flex gap-2">
          {swatch("popover", "popover")}
          {swatch("popover-foreground", "popover-foreground")}
          {pair("popover", "popover")}
        </div>
        <div className="flex gap-2">
          {swatch("card", "card")}
          {swatch("card-foreground", "card-foreground")}
          {pair("card", "card")}
        </div>
      </div>
    </div>
  )
}

export default ColorsPage
