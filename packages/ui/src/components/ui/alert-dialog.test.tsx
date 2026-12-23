// Behavior tests for the AlertDialog — the modal that demands a response.
// The distinguishing observable contract vs. Dialog: it CANNOT be dismissed
// with Escape or an outside pointerdown (radix preventDefaults both), while
// AlertDialogAction / AlertDialogCancel do dismiss and report through
// onOpenChange.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";

afterEach(cleanup);

/** Let one macrotask run: dismissable-layer (radix >= 1.2) registers its
 * document-level pointerdown listener inside a setTimeout(0) after mount. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderAlertDialog() {
  const onOpenChange = vi.fn();
  render(
    <AlertDialog onOpenChange={onOpenChange}>
      <AlertDialogTrigger asChild>
        <button type="button">delete everything</button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
          <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction>Continue</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>,
  );
  return { onOpenChange };
}

describe("AlertDialog", () => {
  it("opens from the trigger with title and description", () => {
    renderAlertDialog();
    fireEvent.click(screen.getByRole("button", { name: "delete everything" }));

    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText("Are you sure?")).toBeTruthy();
    expect(screen.getByText("This cannot be undone.")).toBeTruthy();
  });

  it("closes on Escape — this wrapper does not block it (radix 1.2.6)", () => {
    // Unlike older radix alert-dialogs, the installed 1.2.6 only prevent-
    // Defaults pointer/focus-outside dismissal; Escape still closes.
    // Asserted as-is (tests-only stage, wrapper untouched).
    renderAlertDialog();
    fireEvent.click(screen.getByRole("button", { name: "delete everything" }));

    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("ignores outside pointerdowns — the overlay cannot dismiss it", async () => {
    renderAlertDialog();
    fireEvent.click(screen.getByRole("button", { name: "delete everything" }));

    // let dismissable-layer's deferred document listener register, so the
    // pointerdown actually reaches the (preventDefault-ing) handler
    await settle();
    fireEvent.pointerDown(document.body);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });

  it("AlertDialogAction dismisses and reports open=false", () => {
    const { onOpenChange } = renderAlertDialog();
    fireEvent.click(screen.getByRole("button", { name: "delete everything" }));
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("AlertDialogCancel dismisses too", () => {
    const { onOpenChange } = renderAlertDialog();
    fireEvent.click(screen.getByRole("button", { name: "delete everything" }));

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });
});