// Behavior tests for DisplayCellExpanding — the DisplayCell variant whose
// sections live inside the growing content row (the "expanding" layout:
// left section + content share one flex-grow wrapper, right section sits
// outside it). Presentational, so the contract is structural like
// DisplayCell's, plus the section-wrapper placement that differs.

import { createRef } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import DisplayCellExpanding from "./display-cell-expanding";

afterEach(cleanup);

describe("DisplayCellExpanding", () => {
  it("renders children and both sections", () => {
    render(
      <DisplayCellExpanding
        leftSection={<span>LEFT</span>}
        rightSection={<span>RIGHT</span>}
      >
        Cell content
      </DisplayCellExpanding>,
    );
    expect(screen.getByText("LEFT")).toBeTruthy();
    expect(screen.getByText("Cell content")).toBeTruthy();
    expect(screen.getByText("RIGHT")).toBeTruthy();
  });

  it("places the left section inside the growing content row (expanding layout)", () => {
    render(
      <DisplayCellExpanding leftSection={<span>LEFT</span>}>
        Cell content
      </DisplayCellExpanding>,
    );
    // the left section is wrapped in the same flex-grow row as the content:
    // its closest grow wrapper also contains the content
    const left = screen.getByText("LEFT");
    const content = screen.getByText("Cell content");
    const growRow = left.closest(".flex-grow");
    expect(growRow).toBeTruthy();
    expect(growRow?.contains(content)).toBe(true);
  });

  it("renders without sections", () => {
    render(<DisplayCellExpanding>Only content</DisplayCellExpanding>);
    expect(screen.getByText("Only content")).toBeTruthy();
  });

  it("merges a custom className with the base classes", () => {
    const { container } = render(
      <DisplayCellExpanding className="my-cell">x</DisplayCellExpanding>,
    );
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("flex");
    expect(root.className).toContain("h-10");
    expect(root.className).toContain("my-cell");
  });

  it("forwards the ref to the root element", () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <DisplayCellExpanding ref={ref}>x</DisplayCellExpanding>,
    );
    expect(ref.current).toBe(container.firstElementChild);
  });
});
