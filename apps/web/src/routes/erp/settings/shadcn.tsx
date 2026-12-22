import { createFileRoute } from "@tanstack/react-router"

import ShadcnPage from "@/page-components/erp/settings/ShadcnPage"

/**
 * `/erp/settings/shadcn` — ported from the legacy
 * `pages/erp/settings/shadcn.tsx` (the shadcn component gallery; body
 * in page-components/erp/settings/ShadcnPage.tsx, the 37 Test* demos
 * in page-components/erp/settings/shadcn/).
 *
 * No role gate (legacy had none). The legacy production-only 404
 * (getStaticProps notFound) is not carried — recorded on the page.
 */
export const Route = createFileRoute("/erp/settings/shadcn")({
  component: ShadcnPage,
})
