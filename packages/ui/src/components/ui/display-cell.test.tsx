// Behavior tests for DisplayCell — the read-only table cell shell.
//
// DisplayCell is presentational (no internal state), so the observable
// contract is structural: children render between the optional
// left/right sections, a custom className merges with the base classes,
// and the forwarded ref lands on the root element.

import { createRef } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import DisplayCell from "./display-cell";

afterEach(cleanup);

describe("DisplayCell", () => {
  it("renders children between the optional sections, in order", () => {
    render(
      <DisplayCell
        leftSection={<span>LEFT</span>}
        rightSection={<span>RIGHT</span>}
      >
        Cell content
      </DisplayCell>,
    );

    expect(screen.getByText("LEFT")).toBeTruthy();
    expect(screen.getByText("Cell content")).toBeTruthy();
    expect(screen.getByText("RIGHT")).toBeTruthy();

    // structural order inside the root: left section, content, right section
    const content = screen.getByText("Cell content");
    const root = content.parentElement as HTMLElement;
    expect(root.children[0]?.textContent).toBe("LEFT");
    expect(root.children[1]).toBe(content);
    expect(root.children[2]?.textContent).toBe("RIGHT");
  });

  it("renders without sections", () => {
    render(<DisplayCell>Only content</DisplayCell>);
    expect(screen.getByText("Only content")).toBeTruthy();
  });

  it("merges a custom className with the base classes", () => {
    const { container } = render(<DisplayCell className="my-cell">x</DisplayCell>);
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("flex"); // base (displayCellVariants)
    expect(root.className).toContain("h-10");
    expect(root.className).toContain("my-cell");
  });

  it("forwards the ref to the root element", () => {
    const ref = createRef<HTMLDivElement>();
    const { container } = render(
      <DisplayCell ref={ref}>x</DisplayCell>,
    );
    expect(ref.current).toBe(container.firstElementChild);
  });
});
