// Behavior tests for the Popover (radix popover primitive). Observable
// contract: the trigger click toggles a portal'd dialog-role content,
// aria-expanded reflects the state, Escape and outside pointerdowns
// dismiss it, and the controlled form drives everything through
// open/onOpenChange.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "./popover";

afterEach(cleanup);

/** Let one macrotask run: dismissable-layer (radix >= 1.2) registers its
 * document-level pointerdown listener inside a setTimeout(0) after mount. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderPopover(props: {
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const onOpenChange = props.onOpenChange ?? vi.fn();
  render(
    <Popover
      onOpenChange={onOpenChange}
      defaultOpen={props.defaultOpen}
      open={props.open}
    >
      <PopoverTrigger asChild>
        <button type="button">open popover</button>
      </PopoverTrigger>
      <PopoverContent>
        <p>popover body</p>
      </PopoverContent>
    </Popover>,
  );
  return { onOpenChange };
}

describe("Popover", () => {
  it("opens on trigger click and exposes the dialog-role content", () => {
    renderPopover();
    expect(screen.queryByText("popover body")).toBeNull();

    const trigger = screen.getByRole("button", { name: "open popover" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);
    expect(screen.getByText("popover body")).toBeTruthy();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("clicking the trigger again toggles it closed", () => {
    const { onOpenChange } = renderPopover();
    const trigger = screen.getByRole("button", { name: "open popover" });

    fireEvent.click(trigger);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(trigger);

    expect(screen.queryByText("popover body")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("closes on Escape and on an outside pointerdown", async () => {
    renderPopover();
    fireEvent.click(screen.getByRole("button", { name: "open popover" }));

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByText("popover body")).toBeNull();

    // reopen, then dismiss via outside pointerdown (dismissable-layer
    // registers its document listener in a setTimeout(0) after mount)
    fireEvent.click(screen.getByRole("button", { name: "open popover" }));
    await settle();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByText("popover body")).toBeNull();
  });

  it("defaultOpen renders the content immediately", () => {
    renderPopover({ defaultOpen: true });
    expect(screen.getByText("popover body")).toBeTruthy();
  });

  it("controlled mode: clicking reports intent but open stays put", () => {
    const { onOpenChange } = renderPopover({ open: false });
    const trigger = screen.getByRole("button", { name: "open popover" });

    // open is pinned to false -> clicking reports the intent but nothing renders
    fireEvent.click(trigger);
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
    expect(screen.queryByText("popover body")).toBeNull();
  });
});