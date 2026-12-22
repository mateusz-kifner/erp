// Ported from the legacy app
// (src/page-components/erp/settings/shadcn/TestPagination.tsx) — stage F.
import Pagination from "@/components/ui/Pagination"

function TestPagination() {
  return (
    <>
      <Pagination initialPage={1} totalPages={10} onPageChange={() => {}} />
      <Pagination initialPage={1} totalPages={40} onPageChange={() => {}} />
      <Pagination
        initialPage={1}
        totalPages={40}
        onPageChange={() => {}}
        siblings={1}
      />
    </>
  )
}

export default TestPagination
