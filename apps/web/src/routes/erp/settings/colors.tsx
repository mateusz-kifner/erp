import { createFileRoute } from "@tanstack/react-router"

import ColorsPage from "@/page-components/erp/settings/ColorsPage"

/**
 * `/erp/settings/colors` — ported from the legacy
 * `pages/erp/settings/colors.tsx` (the theme-token swatch sheet; body
 * in page-components/erp/settings/ColorsPage.tsx).
 *
 * No role gate (legacy had none). The legacy production-only 404
 * (getStaticProps notFound) is not carried — recorded on the page.
 */
export const Route = createFileRoute("/erp/settings/colors")({
  component: ColorsPage,
})
