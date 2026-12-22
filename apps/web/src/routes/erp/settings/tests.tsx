import { createFileRoute } from "@tanstack/react-router"

import TestsPage from "@/page-components/erp/settings/TestsPage"

/**
 * `/erp/settings/tests` — ported from the legacy
 * `pages/erp/settings/tests.tsx` (the EditableArray edge-case sheet;
 * body in page-components/erp/settings/TestsPage.tsx).
 *
 * No role gate (legacy had none). The legacy production-only 404
 * (getStaticProps notFound) is not carried — recorded on the page.
 */
export const Route = createFileRoute("/erp/settings/tests")({
  component: TestsPage,
})
