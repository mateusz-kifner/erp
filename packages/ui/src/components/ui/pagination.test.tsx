// Behavior tests for the mantine-backed Pagination control (deepening the
// smoke test beyond the single onPageChange assertion).
//
// Covers: step navigation via the prev/next buttons (callback + the active
// marker moving), boundary disabled states, the ellipsis ranges for many
// pages, aria-current on the active page, and the usePaginationState hook.

import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Pagination, usePaginationState } from "./pagination";

afterEach(cleanup);

function pageButton(page: number): HTMLElement {
  return screen.getByRole("button", { name: String(page) });
}

describe("Pagination navigation", () => {
  it("steps forward with the next button, moving the active marker", () => {
    const onPageChange = vi.fn();
    render(<Pagination initialPage={1} totalPages={5} onPageChange={onPageChange} />);

    // page 1 starts active
    expect(pageButton(1).getAttribute("aria-current")).toBe("page");
    expect(screen.getByLabelText("Go to previous page").hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByLabelText("Go to next page"));
    expect(onPageChange).toHaveBeenLastCalledWith(2);
    expect(pageButton(2).getAttribute("aria-current")).toBe("page");
    expect(pageButton(1).hasAttribute("aria-current")).toBe(false);
    // prev is enabled again after leaving page 1
    expect(screen.getByLabelText("Go to previous page").hasAttribute("disabled")).toBe(false);
  });

  it("jumps to a page number and disables next on the last page", () => {
    const onPageChange = vi.fn();
    render(<Pagination initialPage={4} totalPages={5} onPageChange={onPageChange} />);

    fireEvent.click(pageButton(5));
    expect(onPageChange).toHaveBeenLastCalledWith(5);
    expect(pageButton(5).getAttribute("aria-current")).toBe("page");
    expect(screen.getByLabelText("Go to next page").hasAttribute("disabled")).toBe(true);

    // stepping back
    fireEvent.click(screen.getByLabelText("Go to previous page"));
    expect(onPageChange).toHaveBeenLastCalledWith(4);
    expect(pageButton(4).getAttribute("aria-current")).toBe("page");
  });

  it("marks only the active page with aria-current", () => {
    render(<Pagination initialPage={3} totalPages={5} onPageChange={() => {}} />);
    for (const page of [1, 2, 4, 5]) {
      expect(pageButton(page).hasAttribute("aria-current")).toBe(false);
    }
    expect(pageButton(3).getAttribute("aria-current")).toBe("page");
  });

  it("shows ellipsis ranges for many pages and keeps the edges", () => {
    render(<Pagination initialPage={10} totalPages={20} onPageChange={() => {}} />);

    // range: 1 ... 8 9 10 11 12 ... 20
    expect(pageButton(1)).toBeTruthy();
    expect(pageButton(20)).toBeTruthy();
    for (const page of [8, 9, 10, 11, 12]) {
      expect(pageButton(page)).toBeTruthy();
    }
    // pages outside the window are not rendered
    expect(screen.queryByRole("button", { name: "3" })).toBeNull();
    expect(screen.queryByRole("button", { name: "15" })).toBeNull();
    // two ellipses, announced to screen readers
    expect(screen.getAllByText("More pages").length).toBe(2);
  });

  it("sits in a labelled navigation landmark", () => {
    render(<Pagination initialPage={1} totalPages={3} onPageChange={() => {}} />);
    expect(screen.getByRole("navigation", { name: "pagination" })).toBeTruthy();
  });
});

describe("usePaginationState", () => {
  it("defaults to page 1 with 10 items per page", () => {
    const { result } = renderHook(() => usePaginationState());
    expect(result.current.page).toBe(1);
    expect(result.current.itemsPerPage).toBe(10);
  });

  it("updates page and itemsPerPage through the setters", () => {
    const { result } = renderHook(() =>
      usePaginationState({ page: 2, itemsPerPage: 25 }),
    );
    expect(result.current.page).toBe(2);
    expect(result.current.itemsPerPage).toBe(25);

    act(() => {
      result.current.setPage(5);
      result.current.setItemsPerPage(50);
    });
    expect(result.current.page).toBe(5);
    expect(result.current.itemsPerPage).toBe(50);
  });
});
