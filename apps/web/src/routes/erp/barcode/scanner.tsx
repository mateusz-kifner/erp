import { createFileRoute } from "@tanstack/react-router"

import BarcodeReader from "@/page-components/erp/barcode/Scanner"

/**
 * `/erp/barcode/scanner` — ported from the legacy
 * `pages/erp/barcode/scanner.tsx`.
 *
 * No role gating: the legacy page had no `getServerSideProps` (kept
 * faithful — same shape as the unguarded warehouse route).
 *
 * Reachability (recorded, stage C): the legacy barcode ROUTER is a dead
 * unmounted copy-paste stub of the expense router (stage B finding — not
 * ported), and nothing in the legacy UI links to this page. Ported anyway;
 * reachable by direct URL only, same as legacy.
 */
export const Route = createFileRoute("/erp/barcode/scanner")({
  component: ScannerPage,
})

function ScannerPage() {
  return (
    <div className="flex items-center justify-center">
      <BarcodeReader />
    </div>
  )
}
