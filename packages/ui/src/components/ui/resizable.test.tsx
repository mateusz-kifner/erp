// Behavior tests for the Resizable primitives (react-resizable-panels 3
// behind the shadcn wrapper). The observable contract: the group lays out
// its panels and records the direction, the handle is a focusable
// role=separator carrying the group direction + resize-state attributes,
// and `withHandle` renders the grip affordance.
//
// jsdom note: actual drag/keyboard resizing needs layout measurement, which
// jsdom does not provide — the pointer/keyboard paths are exercised only up
// to "does not throw"; the size outcome is not observable here.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "./resizable";

afterEach(cleanup);

function renderGroup(props: {
  direction?: "horizontal" | "vertical";
  withHandle?: boolean;
} = {}) {
  render(
    <ResizablePanelGroup direction={props.direction ?? "horizontal"}>
      <ResizablePanel defaultSize={50}>panel one</ResizablePanel>
      <ResizableHandle withHandle={props.withHandle} />
      <ResizablePanel defaultSize={50}>panel two</ResizablePanel>
    </ResizablePanelGroup>,
  );
}

function handle(): HTMLElement {
  return document.querySelector(
    '[data-slot="resizable-handle"]',
  ) as HTMLElement;
}

describe("Resizable", () => {
  it("renders the panels inside the group", () => {
    renderGroup();
    const group = document.querySelector(
      '[data-slot="resizable-panel-group"]',
    );
    expect(group).toBeTruthy();
    expect(screen.getByText("panel one")).toBeTruthy();
    expect(screen.getByText("panel two")).toBeTruthy();
    expect(
      document.querySelectorAll('[data-slot="resizable-panel"]').length,
    ).toBe(2);
  });

  it.each(["horizontal", "vertical"] as const)(
    "the group and handle record the %s direction",
    (direction) => {
      renderGroup({ direction });
      const group = document.querySelector(
        '[data-slot="resizable-panel-group"]',
      ) as HTMLElement;
      expect(group.getAttribute("data-panel-group-direction")).toBe(direction);
      expect(handle().getAttribute("data-panel-group-direction")).toBe(
        direction,
      );
    },
  );

  it("the handle is a focusable separator with the resize-state attributes", () => {
    renderGroup();
    const el = handle();
    expect(el.getAttribute("role")).toBe("separator");
    expect(el.getAttribute("tabindex")).toBe("0");
    expect(el.getAttribute("data-resize-handle-state")).toBe("inactive");
    expect(el.getAttribute("data-panel-resize-handle-enabled")).toBe("true");
    expect(el.getAttribute("data-resize-handle")).toBe("");
  });

  it("withHandle renders the grip affordance, and without it there is none", () => {
    renderGroup({ withHandle: true });
    const withGrip = handle();
    expect(withGrip.querySelector("svg")).toBeTruthy();

    cleanup();
    renderGroup({ withHandle: false });
    expect(handle().querySelector("svg")).toBeNull();
  });

  it("keyboard input on the handle does not throw (resize outcome needs layout — jsdom limit)", () => {
    renderGroup();
    const el = handle();
    expect(() => {
      fireEvent.keyDown(el, { key: "ArrowRight" });
      fireEvent.keyDown(el, { key: "ArrowLeft" });
      fireEvent.keyDown(el, { key: "Enter" });
    }).not.toThrow();
    // panels are untouched without layout measurement
    expect(
      document.querySelectorAll('[data-slot="resizable-panel"]').length,
    ).toBe(2);
  });
});
