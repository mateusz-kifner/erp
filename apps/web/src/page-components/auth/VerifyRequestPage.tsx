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
//   counterpart; callbackURL defaults to "/"). Recorded deviation.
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

import type { ClientConfig } from "@/server/config"

interface VerifyRequestPageProps {
  config: ClientConfig
  host: string | null
}

function VerifyRequestPage({ config, host }: VerifyRequestPageProps) {
  const t = useTranslation()

  useEffect(() => {
    if (config.demo) {
      // Legacy getServerSideProps demo redirect (see the record above).
      window.location.href = "/api/auth/magic-link/verify?token=testuser"
    }
  }, [config.demo])

  return (
    <div className="flex h-screen w-full flex-col items-center justify-center">
      <div className="flex w-[30rem] flex-col gap-4 rounded border border-stone-600 border-solid bg-stone-800 p-8">
        <img
          src="/logo.png"
          alt="BlueVoid ERP"
          className="object-scale-down"
        />
        <h3 className="text-center">
          {t.sign_in} {t.to} {config.organizationName}
        </h3>
        <h1>{t.check_your_email}</h1>
        <p>{t.sign_in_link_sent}</p>
        <p>
          <Link to="/">{host}</Link>
        </p>
      </div>
    </div>
  )
}

export default VerifyRequestPage
