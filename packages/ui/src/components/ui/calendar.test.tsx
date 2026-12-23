// Behavior tests for the Calendar (react-day-picker behind shadcn's
// Calendar). The observable contract: the caption names the displayed
// month, the grid exposes one gridcell per day keyed by data-day (ISO),
// day buttons report the picked date through onSelect, the `selected`
// prop marks its cell (data-selected/aria-selected), and the nav buttons
// report month changes through onMonthChange.
//
// react-day-picker only renders interactive DayButtons when `mode` (or
// onDayClick) is set — without it the cells are text-only — so every
// render here passes mode="single".

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Calendar } from "./calendar";

afterEach(cleanup);

const JANUARY_2024 = new Date(2024, 0, 1);

function dayCell(iso: string): HTMLElement {
  const cell = document.querySelector(`[data-day="${iso}"]`);
  expect(cell, `day cell ${iso} should exist`).toBeTruthy();
  return cell as HTMLElement;
}

function dayButton(iso: string): HTMLElement {
  const button = dayCell(iso).querySelector("button");
  expect(button, `day button ${iso} should exist`).toBeTruthy();
  return button as HTMLElement;
}

describe("Calendar", () => {
  it("renders the month grid with its caption", () => {
    render(<Calendar mode="single" month={JANUARY_2024} />);

    // the caption announces the displayed month
    const caption = document.querySelector('[role="status"]');
    expect(caption?.textContent).toContain("January");
    expect(caption?.textContent).toContain("2024");

    // the grid labels itself and holds the day cells
    const grid = screen.getByRole("grid");
    expect(grid.getAttribute("aria-label")).toBeTruthy();
    expect(dayCell("2024-01-01")).toBeTruthy();
    expect(dayCell("2024-01-31")).toBeTruthy();
  });

  it("clicking a day button reports the picked date", () => {
    const onSelect = vi.fn();
    render(
      <Calendar mode="single" month={JANUARY_2024} onSelect={onSelect} />,
    );

    fireEvent.click(dayButton("2024-01-15"));

    expect(onSelect).toHaveBeenCalledTimes(1);
    const picked = onSelect.mock.calls[0]?.[0] as Date;
    expect(picked.getFullYear()).toBe(2024);
    expect(picked.getMonth()).toBe(0);
    expect(picked.getDate()).toBe(15);
  });

  it("marks the selected day's cell", () => {
    render(
      <Calendar
        mode="single"
        month={JANUARY_2024}
        selected={new Date(2024, 0, 10)}
      />,
    );

    const selected = dayCell("2024-01-10");
    expect(selected.getAttribute("data-selected")).toBeTruthy();
    expect(selected.getAttribute("aria-selected")).toBe("true");
    // a non-selected day carries neither
    const plain = dayCell("2024-01-11");
    expect(plain.hasAttribute("data-selected")).toBe(false);
  });

  it("the next/previous nav buttons report month changes", () => {
    const onMonthChange = vi.fn();
    render(
      <Calendar
        mode="single"
        month={JANUARY_2024}
        onMonthChange={onMonthChange}
      />,
    );

    const next = screen.getByRole("button", { name: /next month/i });
    fireEvent.click(next);
    expect(onMonthChange).toHaveBeenCalledTimes(1);
    const moved = onMonthChange.mock.calls[0]?.[0] as Date;
    expect(moved.getFullYear()).toBe(2024);
    expect(moved.getMonth()).toBe(1);

    const previous = screen.getByRole("button", { name: /previous month/i });
    fireEvent.click(previous);
    expect(onMonthChange).toHaveBeenLastCalledWith(
      expect.any(Date),
    );
  });

  it("marks today's cell when the displayed month contains it", () => {
    // fixed "today" keeps the test deterministic
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2024, 0, 20));
      render(<Calendar mode="single" month={JANUARY_2024} />);
      expect(dayCell("2024-01-20").getAttribute("data-today")).toBeTruthy();
      expect(dayCell("2024-01-21").hasAttribute("data-today")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});