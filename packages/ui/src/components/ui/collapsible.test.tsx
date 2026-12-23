// Behavior tests for the Collapsible (radix collapsible primitive).
// Observable contract: the content is absent from the DOM while closed,
// the trigger click toggles it (and aria-expanded / data-state track the
// state), and the controlled form drives it through open/onOpenChange.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "./collapsible";

afterEach(cleanup);

function renderCollapsible(props: {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const onOpenChange = props.onOpenChange ?? vi.fn();
  render(
    <Collapsible
      defaultOpen={props.defaultOpen}
      open={props.open}
      onOpenChange={onOpenChange}
    >
      <CollapsibleTrigger asChild>
        <button type="button">toggle</button>
      </CollapsibleTrigger>
      <CollapsibleContent>collapsible body</CollapsibleContent>
    </Collapsible>,
  );
  return { onOpenChange };
}

describe("Collapsible", () => {
  it("keeps the content out of the DOM while closed", () => {
    renderCollapsible();
    expect(screen.queryByText("collapsible body")).toBeNull();
  });

  it("the trigger click mounts the content, a second click unmounts it", async () => {
    renderCollapsible();
    const trigger = screen.getByRole("button", { name: "toggle" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);
    expect(screen.getByText("collapsible body")).toBeTruthy();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("data-state")).toBe("open");

    fireEvent.click(trigger);
    await waitFor(() =>
      expect(screen.queryByText("collapsible body")).toBeNull(),
    );
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("data-state")).toBe("closed");
  });

  it("defaultOpen starts expanded", () => {
    renderCollapsible({ defaultOpen: true });
    expect(screen.getByText("collapsible body")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "toggle" }).getAttribute("data-state"),
    ).toBe("open");
  });

  it("reports transitions through onOpenChange", () => {
    const { onOpenChange } = renderCollapsible();
    const trigger = screen.getByRole("button", { name: "toggle" });

    fireEvent.click(trigger);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(trigger);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("controlled mode: clicking reports intent but open stays put", () => {
    const { onOpenChange } = renderCollapsible({ open: false });
    fireEvent.click(screen.getByRole("button", { name: "toggle" }));

    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(screen.queryByText("collapsible body")).toBeNull();
  });
});