import { useState } from "react"

import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  PaginationRoot,
  usePaginationState,
} from "@bluevoid/ui"

import { TestSection } from "../layout"

export default function TestPagination() {
  const [page, setPage] = useState(1)
  const [bigPage, setBigPage] = useState(1)
  const [siblingsPage, setSiblingsPage] = useState(1)
  const [partsPage, setPartsPage] = useState(3)
  const {
    page: listPage,
    setPage: setListPage,
    itemsPerPage,
    setItemsPerPage,
  } = usePaginationState({ page: 1, itemsPerPage: 10 })

  return (
    <div className="flex flex-col gap-8">
      <TestSection title="Pagination — 10 pages (click a page or the arrows)">
        <Pagination initialPage={1} totalPages={10} onPageChange={setPage} />
        <p className="text-center text-xs text-muted-foreground">
          onPageChange → {page}
        </p>
      </TestSection>

      <TestSection title="Pagination — 40 pages (ellipsis ranges)">
        <Pagination initialPage={1} totalPages={40} onPageChange={setBigPage} />
        <p className="text-center text-xs text-muted-foreground">
          onPageChange → {bigPage}
        </p>
      </TestSection>

      <TestSection title="Pagination — siblings=1, 40 pages (tighter range)">
        <Pagination
          initialPage={1}
          totalPages={40}
          siblings={1}
          onPageChange={setSiblingsPage}
        />
        <p className="text-center text-xs text-muted-foreground">
          onPageChange → {siblingsPage}
        </p>
      </TestSection>

      <TestSection title="usePaginationState — the list-state hook (page + itemsPerPage)">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">
            page {listPage} · itemsPerPage {itemsPerPage}
          </span>
          <button
            type="button"
            className="rounded border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"
            onClick={() => setListPage(listPage - 1)}
            disabled={listPage <= 1}
          >
            Previous
          </button>
          <button
            type="button"
            className="rounded border px-2 py-1 text-xs hover:bg-accent"
            onClick={() => setListPage(listPage + 1)}
          >
            Next
          </button>
          {[5, 10, 20].map((size) => (
            <button
              key={size}
              type="button"
              className="rounded border px-2 py-1 text-xs hover:bg-accent data-[active=true]:border-primary"
              data-active={itemsPerPage === size}
              onClick={() => setItemsPerPage(size)}
            >
              {size} / page
            </button>
          ))}
        </div>
      </TestSection>

      <TestSection title="Compound parts — uncontrolled building blocks">
        <PaginationRoot>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                isActive={partsPage === 1}
                onClick={() => setPartsPage(partsPage - 1)}
              />
            </PaginationItem>
            <PaginationItem>
              <PaginationLink isActive={partsPage === 1} onClick={() => setPartsPage(1)}>
                1
              </PaginationLink>
            </PaginationItem>
            <PaginationItem>
              <PaginationEllipsis />
            </PaginationItem>
            <PaginationItem>
              <PaginationLink isActive={partsPage === 5} onClick={() => setPartsPage(5)}>
                5
              </PaginationLink>
            </PaginationItem>
            <PaginationItem>
              <PaginationNext
                isActive={partsPage === 10}
                onClick={() => setPartsPage(partsPage + 1)}
              />
            </PaginationItem>
          </PaginationContent>
        </PaginationRoot>
        <p className="text-center text-xs text-muted-foreground">
          active page {partsPage} — the parts take plain onClick/isActive, the
          mantine range logic lives in the composed Pagination above.
        </p>
      </TestSection>
    </div>
  )
}