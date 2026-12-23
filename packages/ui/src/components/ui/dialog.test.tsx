// Behavior tests for the Dialog (radix dialog primitive behind shadcn's
// DialogContent). The observable contract: the trigger opens a modal
// portal, focus moves into the dialog, Escape / overlay click / the close
// button dismiss it, onOpenChange reports every state transition, and
// showCloseButton toggles the built-in close affordance.

import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./dialog";

afterEach(cleanup);

/** Let one macrotask run: dismissable-layer (radix >= 1.2) registers its
 * document-level pointerdown listener inside a setTimeout(0) after mount. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderDialog(props: {
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  showCloseButton?: boolean;
} = {}) {
  const onOpenChange = props.onOpenChange ?? vi.fn();
  render(
    <Dialog onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <button type="button">open dialog</button>
      </DialogTrigger>
      <DialogContent showCloseButton={props.showCloseButton}>
        <DialogHeader>
          <DialogTitle>Dialog title</DialogTitle>
          <DialogDescription>Dialog description</DialogDescription>
        </DialogHeader>
        <p>dialog body</p>
        <DialogFooter>
          <DialogClose asChild>
            <button type="button">footer close</button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>,
  );
  return { onOpenChange };
}

describe("Dialog", () => {
  it("stays closed until the trigger is clicked, then renders the modal portal", () => {
    renderDialog();
    const trigger = screen.getByRole("button", { name: "open dialog" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(screen.getByText("Dialog title")).toBeTruthy();
    expect(screen.getByText("Dialog description")).toBeTruthy();
    expect(screen.getByText("dialog body")).toBeTruthy();
    // the trigger now reports the open modal it controls
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  });

  it("moves focus into the dialog when it opens", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "open dialog" }));

    const dialog = screen.getByRole("dialog");
    // radix focuses the content (or its first focusable) on open
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("closes on Escape and reports the transition through onOpenChange", () => {
    const { onOpenChange } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "open dialog" }));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("closes on an overlay pointerdown (dismissable layer)", async () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "open dialog" }));

    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    expect(overlay).toBeTruthy();
    // dismissable-layer registers its document pointerdown listener in a
    // setTimeout(0) after mount — let that macrotask run first
    await settle();
    fireEvent.pointerDown(overlay as Element);

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the built-in close button and a DialogClose both dismiss", async () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "open dialog" }));

    // built-in close button carries an sr-only "Close" label
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // reopen and use the consumer-provided DialogClose instead
    fireEvent.click(screen.getByRole("button", { name: "open dialog" }));
    fireEvent.click(screen.getByRole("button", { name: "footer close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("showCloseButton={false} removes the built-in close button", () => {
    renderDialog({ showCloseButton: false });
    fireEvent.click(screen.getByRole("button", { name: "open dialog" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    // the footer DialogClose still works as an escape hatch
    fireEvent.click(screen.getByRole("button", { name: "footer close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not render the portal content while closed (no forceMount)", () => {
    renderDialog();
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();
  });

  it("restores focus to the trigger when the dialog closes", async () => {
    renderDialog();
    const trigger = screen.getByRole("button", { name: "open dialog" });
    trigger.focus();
    fireEvent.click(trigger);
    // radix moves focus into the dialog on open
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(
      true,
    );

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();

    expect(screen.queryByRole("dialog")).toBeNull();
    // and back to the element that opened it on close (radix restores focus
    // on a later tick)
    expect(document.activeElement).toBe(trigger);
  });
});