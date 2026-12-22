// Ported from the legacy `src/pages/_error.tsx` (Next.js custom error
// page) — stage F: the app-level error surfaces.
//
// Port decisions (recorded):
//
// - The legacy page was Next's catch-all `_error` (plus the thin
//   `404.tsx` / `500.tsx` wrappers that pass a fixed statusCode). The
//   TanStack Start equivalents are the ROOT route's `notFoundComponent`
//   (404) and `errorComponent` (everything else — wired in
//   routes/__root.tsx), both rendering this component; there are no
//   separate /404 and /500 page files. The legacy
//   `getInitialProps` statusCode extraction (`res.statusCode ??
//   err.statusCode ?? 404`) became the root route's error mapping
//   (`error.statusCode ?? 500` — a thrown error WITHOUT a statusCode is
//   a server error, not a missing page, so 500 is the right default
//   there; the legacy default of 404 only applied to the res/err-less
//   client-crash branch, which this component still renders via the
//   falsy-status branch below).
// - `next/link` -> the router `Link`.
// - BUG FIX (stage F judgment, recorded): the legacy "Go back" link
//   carried `className="bold text-lg"` — `bold` is not a Tailwind
//   utility (the class was dead in legacy too). Fixed to `font-bold`,
//   the legacy intent.
import { Link } from "@tanstack/react-router"

import { toHTTPErrorName } from "@/utils/HTTPError"

interface ErrorPageProps {
  statusCode?: number
}

function ErrorPage({ statusCode }: ErrorPageProps) {
  return (
    <div className="mt-20 w-full text-center text-xl">
      {statusCode
        ? `${statusCode} | ${toHTTPErrorName(statusCode)}`
        : "An error occurred on client"}
      <br />
      <Link to="/" className="text-lg font-bold">
        Go back
      </Link>
    </div>
  )
}

export default ErrorPage
