// Behavior tests for the Sheet — the side-anchored dialog (radix dialog
// primitive). Observable contract: trigger opens the sheet, the `side`
// prop selects the anchoring classes (right/left/top/bottom), the
// built-in Close button and Escape dismiss it, and onOpenChange tracks
// the transitions.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./sheet";

afterEach(cleanup);

function renderSheet(side?: "top" | "right" | "bottom" | "left") {
  const onOpenChange = vi.fn();
  render(
    <Sheet onOpenChange={onOpenChange}>
      <SheetTrigger asChild>
        <button type="button">open sheet</button>
      </SheetTrigger>
      <SheetContent side={side}>
        <SheetHeader>
          <SheetTitle>Sheet title</SheetTitle>
          <SheetDescription>Sheet description</SheetDescription>
        </SheetHeader>
        <p>sheet body</p>
        <SheetFooter>
          <span>footer</span>
        </SheetFooter>
      </SheetContent>
    </Sheet>,
  );
  return { onOpenChange };
}

function sheetContent(): HTMLElement {
  return document.querySelector(
    '[data-slot="sheet-content"]',
  ) as HTMLElement;
}

describe("Sheet", () => {
  it("opens from the trigger and renders title/description/body", () => {
    renderSheet();
    expect(screen.queryByText("Sheet title")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "open sheet" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Sheet title")).toBeTruthy();
    expect(screen.getByText("Sheet description")).toBeTruthy();
    expect(screen.getByText("sheet body")).toBeTruthy();
  });

  it("defaults to the right side (inset-y-0 right-0 classes)", () => {
    renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "open sheet" }));

    const content = sheetContent();
    expect(content.className).toContain("inset-y-0");
    expect(content.className).toContain("right-0");
    expect(content.className).toContain("slide-in-from-right");
  });

  it.each([
    ["left", "left-0", "slide-in-from-left"],
    ["top", "top-0", "slide-in-from-top"],
    ["bottom", "bottom-0", "slide-in-from-bottom"],
  ] as const)("side=%s anchors with %s + %s", (side, anchor, slide) => {
    renderSheet(side);
    fireEvent.click(screen.getByRole("button", { name: "open sheet" }));

    const content = sheetContent();
    expect(content.className).toContain(anchor);
    expect(content.className).toContain(slide);
  });

  it("the built-in Close button dismisses and reports open=false", () => {
    const { onOpenChange } = renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "open sheet" }));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("closes on Escape", () => {
    renderSheet();
    fireEvent.click(screen.getByRole("button", { name: "open sheet" }));

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});