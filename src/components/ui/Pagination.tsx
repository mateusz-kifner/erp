import { useId, useState } from "react";

import { usePagination } from "@mantine/hooks";
import {
  IconChevronLeft,
  IconChevronRight,
  IconDots,
} from "@tabler/icons-react";
import { cn } from "@/utils/cn";
import Button from "./Button";

interface PaginationProps {
  siblings?: number;
  initialPage: number;
  // TODO PC8: controlled active page. ApiList resets its page to 1 whenever
  // the search or the page size changes; without this the Mantine-internal
  // active stayed on the old page and the highlight (and the Previous/Next
  // mute state) disagreed with the table (measured: search from page 2 left
  // no page highlighted). Omitted by callers that keep their own state.
  page?: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

function Pagination({
  siblings = 2,
  initialPage,
  page,
  totalPages,
  onPageChange,
}: PaginationProps) {
  const uuid = useId();
  const { range, active, setPage } = usePagination({
    total: totalPages,
    initialPage,
    page,
    onChange: onPageChange,
    siblings,
  });

  return (
    <nav className="flex items-center justify-center gap-px">
      <button
        type="button"
        className={cn(
          "inline-flex h-9 w-9 items-center justify-center rounded-md",
          active === 1
            ? "text-stone-500"
            : "text-blue-600 hover:bg-black hover:bg-opacity-30 hover:text-blue-600",
        )}
        onClick={() => setPage(active - 1)}
        disabled={active === 1}
      >
        <IconChevronLeft />
        <span className="sr-only">Previous</span>
      </button>

      {range.map((page, index) => {
        if (page === "dots") {
          return (
            <IconDots
              key={`${uuid}_${index}`}
              className="text-stone-500 dark:text-stone-200"
              size={16}
            />
          );
        }

        return (
          <button
            type="button"
            key={`${uuid}_${index}`}
            className={cn(
              "inline-flex h-9 w-9 items-center justify-center rounded-md font-medium text-base",
              active === page
                ? "bg-blue-500/50 text-white"
                : "text-stone-600 hover:bg-black hover:bg-opacity-30 dark:text-stone-300 hover:text-blue-600",
            )}
            onClick={() => setPage(page)}
            aria-current={active === page ? "page" : undefined}
          >
            {page}
          </button>
        );
      })}

      <button
        type="button"
        className={cn(
          "inline-flex h-9 w-9 items-center justify-center rounded-md",
          // >= not ===: a zero-page range (a search matching nothing) made
          // the old equality test leave Next ENABLED with no pages to advance
          // to; >= also disables it when the range shrinks below the active
          // page. Same fault fixed in the apps/web copy (TODO PC5).
          active >= totalPages
            ? "text-stone-500"
            : "text-blue-600 hover:bg-black hover:bg-opacity-30 hover:text-blue-600",
        )}
        onClick={() => setPage(active + 1)}
        disabled={active >= totalPages}
      >
        <span className="sr-only">Next</span>
        <IconChevronRight />
      </button>
    </nav>
  );
}
interface usePaginationDataProps {
  page: number;
  itemsPerPage: number;
}

function usePaginationState(initialState?: usePaginationDataProps) {
  const [page, setPage] = useState<number>(initialState?.page ?? 1);
  const [itemsPerPage, setItemsPerPage] = useState<number>(
    initialState?.itemsPerPage ?? 10,
  );
  return { page, setPage, itemsPerPage, setItemsPerPage };
}

export default Pagination;
export { usePaginationState };
