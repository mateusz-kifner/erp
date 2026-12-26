// Test-purge (2026-12-26): the seven Radix-dialog behavior tests that only
// re-exercised the vendored primitive (portal open, focus move, Escape,
// overlay dismiss, close buttons, portal gating, focus restore) were removed
// as framework-testing — dialog.tsx has no local logic beyond showCloseButton.
// The one test below pins OUR local addition: the showCloseButton prop.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  it("showCloseButton={false} removes the built-in close button", () => {
    renderDialog({ showCloseButton: false });
    fireEvent.click(screen.getByRole("button", { name: "open dialog" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    // the footer DialogClose still works as an escape hatch
    fireEvent.click(screen.getByRole("button", { name: "footer close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});