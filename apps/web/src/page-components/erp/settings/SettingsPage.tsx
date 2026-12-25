// Ported from the legacy `src/pages/erp/settings/index.tsx` (Next.js page).
//
// Route-level extraction: the page body lives here; routes/erp/settings/
// index.tsx is the thin route (same pattern as GlobalPropertiesPage).
//
// Port decisions (recorded):
//
// - GATING: legacy had NO getServerSideProps gate (the iron-session
//   version is commented out in the legacy file) — so this route stays
//   ungated, faithful. Without a session `session.me` fails and the page
//   renders its `!userData` fallback card (sign-out only), exactly like
//   legacy.
// - `signOut` (next-auth/react) -> `authClient.signOut()` + navigate to
//   "/" — Better Auth's signOut does not redirect itself; NextAuth's
//   default callbackUrl was the app root.
// - `useSession` (next-auth/react) -> `authClient.useSession()`
//   (better-auth/react); the role check rides the session's user
//   additional field like the rest of the ported role gates.
// - The language Select was `disabled={true}` in legacy because the
//   legacy `_app` force-pushed locale "pl" on every render (a disabled
//   control could not fight that effect). The new app has no such hack —
//   the select is wired to `setLocale` (cookie-persisted, <html lang>
//   included) instead of shipping a dead control. Recorded deviation.
// - The `settings.randomNumber` SUBSCRIPTION (a `<div>{test}</div>`
//   demo value under debug) is dropped: step 2 ships no WebSocket code
//   (TODO.md) and the procedure was never ported (stage-D record in
//   features/settings/src/router.ts). The legacy `demoVal` state was
//   dead (only the subscription's separate `test` state rendered) —
//   dropped with it.
// - The "ExtendedList" debug toggle is dropped: it toggled the legacy
//   experimental context, which stage C deliberately did not port (see
//   routes/erp.tsx) and no ported component reads the flag.
// - `env.NEXT_PUBLIC_DEMO` -> the `config.demo` prop (the route loader
//   feeds it from the getClientConfig server function — src/server/
//   config.ts; the legacy t3-env module is server-only here).
// - The legacy debug test-links were `next/link` elements styled with
//   `buttonVariants({ className: "w-1/3" })` — kept as router `Link`s
//   with the same variants (default variant, faithful).
// - Unused legacy imports (IconCalendar, IconMenu2) dropped; everything
//   else verbatim, including the hardcoded Polish section headers
//   (legacy never i18n'd them).
import { useEffect, useId } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { LOCALES, type Locale, useLocale, useTranslation } from "@bluevoid/i18n"
import {
  IconBug,
  IconHelpCircle,
  IconLogout,
  IconMail,
  IconMoonStars,
  IconSettings,
  IconSun,
  IconUser,
  IconUserCircle,
} from "@tabler/icons-react"

import Button, { buttonVariants } from "@/components/ui/Button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/Select"
import { useWelcomeGuide } from "@/components/welcome/WelcomeGuideProvider"
import { useUserContext } from "@/context/userContext"
import { useLoaded } from "@/hooks/useLoaded"
import { useFlag } from "@/hooks/useFlag"
import FlagSettings from "@/components/Flags/FlagSettings"
import FlagSettingBoolean from "@/components/Flags/FlagSettingBoolean"
import FlagSettingEnum from "@/components/Flags/FlagSettingEnum"
import FlagSettingString from "@/components/Flags/FlagSettingString"
import { authClient } from "@/lib/auth-client"
import { trpc } from "@/lib/trpc"
import type { ClientConfig } from "@/server/config"

interface SettingsPageProps {
  config: ClientConfig
}

function SettingsPage({ config }: SettingsPageProps) {
  const navigate = useNavigate()
  const loaded = useLoaded()
  const uuid = useId()
  const { data: session } = authClient.useSession()
  const { data: userData } = trpc.session.me.useQuery()
  const t = useTranslation()
  const { locale, setLocale } = useLocale()
  const { debug, toggleDebug, toggleTheme, theme } = useUserContext()
  // 6.6: the welcome guide's second manual entry (the Header button is the
  // first; the first-run trigger lives in the provider).
  const { open: openGuide } = useWelcomeGuide()

  const { flags: rootFlags, toggle: rootToggle } = useFlag("root")

  useEffect(() => {
    if (loaded && typeof rootFlags?.zoom_level === "string") {
      const html = document.getElementsByTagName("html")[0] as HTMLHtmlElement
      const zoom_level = Number.parseInt(rootFlags.zoom_level) ?? 0
      html.style.fontSize = `${16 + zoom_level * 2}px`
    }
  }, [rootFlags?.zoom_level])

  const signOutAndGoHome = async () => {
    await authClient.signOut()
    void navigate({ href: "/" })
  }

  const changeLocale = (value: string) => {
    setLocale(value as Locale)
  }

  if (!userData) {
    return (
      <div className="flex w-full flex-row items-start justify-center pt-28 pb-12 font-sans dark:text-gray-200">
        <div className="card mx-auto w-[36rem] bg-white shadow-xl dark:bg-stone-800">
          <IconUserCircle className="-mt-20 mx-auto h-32 w-32 rounded-full border-8 border-white bg-gray-200 stroke-slate-900 dark:border-stone-800 dark:bg-stone-800 dark:stroke-gray-200" />
          <hr className="mt-8 dark:border-stone-600" />
          <div className="flex flex-col gap-3 p-4">
            <Button
              onClick={() => {
                void signOutAndGoHome()
              }}
              leftSection={<IconLogout />}
            >
              {t.sign_out}
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex w-full flex-row items-start justify-center pt-28 pb-12 font-sans dark:text-gray-200">
      <div className="card mx-auto w-[36rem] bg-white shadow-xl dark:bg-stone-800">
        <IconUserCircle className="-mt-20 mx-auto h-32 w-32 rounded-full border-8 border-white bg-gray-200 stroke-slate-900 dark:border-stone-800 dark:bg-stone-800 dark:stroke-gray-200" />
        <div className="mt-2 text-center font-medium text-3xl">
          {userData?.name}
        </div>
        <hr className="mt-8 dark:border-stone-600" />
        <div className="flex flex-col gap-3 p-4">
          <Button
            onClick={() => {
              void signOutAndGoHome()
            }}
            leftSection={<IconLogout />}
          >
            {t.sign_out}
          </Button>
          <div className="flex items-center justify-stretch">
            <span className="w-1/2">{t.language}</span>
            <Select value={locale} onValueChange={changeLocale}>
              <SelectTrigger className="w-1/2">
                <SelectValue placeholder={`${t.select} ...`} />
              </SelectTrigger>
              <SelectContent>
                {LOCALES.map((val, index) => (
                  <SelectItem value={val} key={`${uuid}:${index}`}>
                    {(t[val as keyof typeof t] as string | undefined) ?? val}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            onClick={toggleTheme}
            leftSection={theme === 1 ? <IconSun /> : <IconMoonStars />}
          >
            {theme === 1 ? t.light_theme : t.dark_theme}
          </Button>

          <Button
            onClick={openGuide}
            leftSection={<IconHelpCircle />}
          >
            {t.welcome.button_label}
          </Button>

          <Button
            onClick={() => {
              void navigate({ href: "/erp/settings/email-credentials" })
            }}
            leftSection={<IconMail />}
          >
            <p className="first-letter:uppercase">
              {t.emailMessage.singular} {t.credentials}
            </p>
          </Button>

          {(session?.user.role === "manager" ||
            session?.user.role === "admin") && (
            <>
              <Button
                onClick={() => {
                  void navigate({ href: "/erp/user" })
                }}
                leftSection={<IconUser />}
              >
                <span className="capitalize"> {t.manage}</span>
                {t.user.plural}
              </Button>
              <Button
                onClick={() => {
                  void navigate({ href: "/erp/global-properties" })
                }}
                leftSection={<IconSettings />}
              >
                {t.globalProperty.plural}
              </Button>
            </>
          )}

          <div className="flex flex-col gap-3 pb-3">
            <h3 className="font-bold">Opcje nawigacji</h3>

            <FlagSettings
              group="navigation"
              className="pl-2"
              BooleanComponent={FlagSettingBoolean}
              EnumComponent={FlagSettingEnum}
              StringComponent={FlagSettingString}
            />
          </div>
          <div className="flex flex-col gap-3 pb-3">
            <h3 className="font-bold">Opcje kalendarza</h3>

            <FlagSettings
              group="calendar"
              className="pl-2"
              BooleanComponent={FlagSettingBoolean}
              EnumComponent={FlagSettingEnum}
              StringComponent={FlagSettingString}
            />
          </div>
          <div className="flex flex-col gap-3 pb-3">
            <h3 className="font-bold">Opcje inne</h3>
            <FlagSettings
              group="root"
              className="pl-2"
              BooleanComponent={FlagSettingBoolean}
              EnumComponent={FlagSettingEnum}
              StringComponent={FlagSettingString}
            />
          </div>
          {!config.demo && (
            <Button
              onClick={() => {
                toggleDebug()
              }}
              leftSection={<IconBug />}
            >
              Debug {debug ? "ON" : "OFF"}
            </Button>
          )}
          {debug && (
            <>
              <Button
                onClick={() => {
                  rootToggle("editable_address_mode")
                }}
                leftSection={<IconBug />}
              >
                Address input mode: {rootFlags?.editable_address_mode}
              </Button>

              <div className="flex gap-2">
                <Link
                  className={buttonVariants({ className: "w-1/3" })}
                  to="/erp/settings/colors"
                >
                  Test Colors
                </Link>
                <Link
                  className={buttonVariants({ className: "w-1/3" })}
                  to="/erp/settings/shadcn"
                >
                  Test Basic UI
                </Link>
                <Link
                  className={buttonVariants({ className: "w-1/3" })}
                  to="/erp/settings/editable"
                >
                  Test Form UI
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default SettingsPage
