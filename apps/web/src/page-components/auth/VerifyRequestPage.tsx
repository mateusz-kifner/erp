// Ported from the legacy `src/pages/auth/verify-request.tsx` — stage F.
//
// Port decisions (recorded):
//
// - The legacy DEMO branch redirected SERVER-SIDE (getServerSideProps)
//   to the fixed-token email callback
//   (`/api/auth/callback/email?token=testuser&...`, absolute
//   localhost:3000 URL). The TanStack router cannot navigate to the
//   API server route, so the demo redirect became a client-side
//   `window.location.href` assignment to the Better Auth magic-link
//   verify endpoint (`/api/auth/magic-link/verify?token=testuser` —
//   the token identifies the user, so the legacy `email=` param has no
//   counterpart; `callbackURL=/` is explicit since stage 6.2 — without
//   it the endpoint answers 200 JSON instead of redirecting). Stage 6.2:
//   the URL moved to lib/demo-auth.ts and this effect only serves DIRECT
//   visits (the SigninPage demo button navigates there itself — this
//   page's effect double-fired the single-use verify in dev, recorded on
//   SigninPage); a document-attribute guard makes a double fire here
//   harmless too.
// - The legacy hardcoded pl/en strings became the i18n dictionary keys
//   `check_your_email` / `sign_in_link_sent` (same wording in both
//   languages, verbatim) — the app-wide convention since stage A.
// - `host` came from `getServerSideProps` (`context.req.headers.host`);
//   it now comes from the getHost serverFn via the route loader. On a
//   purely client-side navigation the loader still resolves it (the
//   serverFn runs server-side), so the display is equivalent.
// - The legacy `next/link` wrapping the host text (`href="/"`) became
//   the router `Link` — verbatim, including the (odd) "/" destination.
import { useEffect } from "react"
import { Link } from "@tanstack/react-router"
import { useTranslation } from "@bluevoid/i18n"

import { DEMO_MAGIC_LINK_VERIFY_URL } from "@/lib/demo-auth"
import type { ClientConfig } from "@/server/config"

interface VerifyRequestPageProps {
  config: ClientConfig
  host: string | null
}

function VerifyRequestPage({ config, host }: VerifyRequestPageProps) {
  const t = useTranslation()

  useEffect(() => {
    if (!config.demo) return
    // Legacy getServerSideProps demo redirect (see the record above), now
    // for DIRECT visits only — the SigninPage demo button navigates
    // straight to the verify URL since stage 6.2 (the effect hop
    // double-fired the single-use verify; recorded there).
    //
    // Double-fire guard: the effect was observed running twice in dev
    // (cause not pinned down — no StrictMode in the tree). The verify
    // endpoint is single-use, so a second fire answers INVALID_TOKEN and
    // its error redirect wins over the first, successful one. A document
    // attribute survives component remounts and resets on a full page
    // load (re-visits within one document session are a non-issue: the
    // token row is consumed either way).
    const root = document.documentElement
    if (root.hasAttribute("data-demo-verify-redirected")) return
    root.setAttribute("data-demo-verify-redirected", "1")
    window.location.href = DEMO_MAGIC_LINK_VERIFY_URL
  }, [config.demo])

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center">
      {/* dark card under both themes: explicit light text (TODO PC4,
          PC3's pattern). The card is a fixed 30rem wide, which overflows
          a phone viewport (measured: a 375px window clipped the card's
          sides and the paragraph lines); max-w-full keeps the desktop
          size and lets narrow screens shrink the card. */}
      <div className="flex w-[30rem] max-w-full flex-col gap-4 rounded border border-stone-600 border-solid bg-stone-800 p-8">
        <img
          src="/logo.png"
          alt="BlueVoid ERP"
          className="object-scale-down"
        />
        <h3 className="text-center text-stone-100">
          {t.sign_in} {t.to} {config.organizationName}
        </h3>
        <h1 className="text-stone-100">{t.check_your_email}</h1>
        <p className="text-stone-100">{t.sign_in_link_sent}</p>
        <p className="text-stone-100">
          <Link to="/">{host}</Link>
        </p>
      </div>
    </div>
  )
}

export default VerifyRequestPage
