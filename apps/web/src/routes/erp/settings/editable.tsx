import { createFileRoute } from "@tanstack/react-router"

import EditablePage from "@/page-components/erp/settings/EditablePage"

/**
 * `/erp/settings/editable` — ported from the legacy
 * `pages/erp/settings/editable.tsx` (the editable-component gallery;
 * body in page-components/erp/settings/EditablePage.tsx).
 *
 * No role gate (legacy had none). The legacy production-only 404
 * (getStaticProps notFound) is not carried — recorded on the page.
 */
export const Route = createFileRoute("/erp/settings/editable")({
  component: EditablePage,
})
