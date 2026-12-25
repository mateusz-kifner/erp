import { useEffect } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { LOCALES, useLocale, useTranslation } from "@bluevoid/i18n"

// The ported ERP pages bring their own legacy shadcn Button
// (components/ui/Button.tsx, default export); the starter's lowercase
// button.tsx was removed to keep the two from differing only by file-name
// casing in the same program (TS1149). The legacy component covers every
// variant/size this page uses.
import Button from "@/components/ui/Button"
import { trpc } from "@/lib/trpc"

export const Route = createFileRoute("/")({ component: App })

function App() {
  const ping = trpc.ping.useQuery()
  // Proof of life for the i18n carry-over: the language switcher below uses
  // the legacy dictionaries (labels `t.pl` / `t.en`, option list like the
  // legacy settings page) and flipping it re-renders the app in the other
  // locale (persisted in the bluevoid-locale cookie, <html lang> included).
  const t = useTranslation()
  const { locale, setLocale } = useLocale()

  // Initialize theme (legacy `_app.tsx` effect — the copies in routes/auth.tsx
  // and routes/erp.tsx). The root route sits outside both themed shells and
  // ran no init at all, so it rendered the light `:root` palette for every
  // visitor: a dark-theme user signed in (the magic-link callback lands on
  // `/`) got a white page while /auth and /erp rendered dark. Same read of
  // the stored `user-theme` flag as the sibling shells.
  useEffect(() => {
    const theme = localStorage.getItem("user-theme")
    const htmlElement = document.querySelector("html")
    htmlElement?.classList.add(theme === "0" ? "light" : "dark")
  }, [])

  return (
    <div className="flex min-h-svh p-6">
      <div className="flex max-w-md min-w-0 flex-col gap-4 text-sm leading-loose">
        <div>
          <h1 className="font-medium">Project ready!</h1>
          <p>You may now add components and start building.</p>
          <p>We&apos;ve already added the button component for you.</p>
          <Button className="mt-2">Button</Button>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted-foreground">{t.language}</span>
          <div className="flex gap-1">
            {LOCALES.map((value) => (
              <Button
                key={value}
                size="sm"
                variant={locale === value ? "default" : "outline"}
                onClick={() => setLocale(value)}
              >
                {t[value]}
              </Button>
            ))}
          </div>
        </div>
        <p className="text-muted-foreground">
          tRPC ping:{" "}
          {ping.isPending
            ? "…"
            : ping.data?.ok
              ? `ok (${ping.data.now})`
              : "failed"}
        </p>
      </div>
    </div>
  )
}
