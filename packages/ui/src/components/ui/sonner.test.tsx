// Behavior tests for the sonner Toaster — the app-wide toast bus. The
// observable contract: the Toaster renders its notification region,
// toast()/toast.success()/... push toasts whose message text shows up in
// the region, toasts stack, action buttons render and fire their onClick,
// toast.dismiss(id) removes a specific toast, and the closeButton prop adds
// a per-toast dismiss button.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Toaster } from "./sonner";

afterEach(() => {
  cleanup();
  // the sonner bus is module-global: clear any toast a test left behind
  toast.dismiss();
});

function toasterRegion(): HTMLElement {
  // sonner 2.x renders the region as a bare
  // <section aria-label="Notifications alt+T"> — the
  // [data-sonner-toaster] list only exists once toasts are present
  return document.querySelector(
    'section[aria-label^="Notifications"]',
  ) as HTMLElement;
}

describe("Toaster", () => {
  it("renders the notification region empty", () => {
    render(<Toaster position="bottom-right" />);
    const region = toasterRegion();
    expect(region).toBeTruthy();
    expect(region.getAttribute("aria-label")).toBeTruthy();
    // no toast list items yet
    expect(region.querySelector("[data-sonner-toast]")).toBeNull();
  });

  it("toast.success shows the message in the region", async () => {
    render(<Toaster />);
    toast.success("Saved");

    await waitFor(() => expect(screen.getByText("Saved")).toBeTruthy());
    expect(toasterRegion().contains(screen.getByText("Saved"))).toBe(true);
  });

  it("toasts stack in order", async () => {
    render(<Toaster />);
    toast("First message");
    toast("Second message");

    await waitFor(() => expect(screen.getByText("First message")).toBeTruthy());
    expect(screen.getByText("Second message")).toBeTruthy();
    const toasts = toasterRegion().querySelectorAll("[data-sonner-toast]");
    expect(toasts.length).toBe(2);
  });

  it("an action button renders and fires its onClick", async () => {
    const onAction = vi.fn();
    render(<Toaster />);
    toast("Undo this?", {
      action: { label: "Undo", onClick: onAction },
    });

    await waitFor(() => expect(screen.getByText("Undo this?")).toBeTruthy());
    const actionButton = screen.getByRole("button", { name: "Undo" });
    fireEvent.click(actionButton);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("toast.dismiss(id) removes that toast and leaves the others", async () => {
    render(<Toaster />);
    const keepId = toast("Keep me");
    const removeId = toast("Remove me");

    await waitFor(() => expect(screen.getByText("Keep me")).toBeTruthy());
    expect(screen.getByText("Remove me")).toBeTruthy();

    toast.dismiss(removeId);

    await waitFor(() => expect(screen.queryByText("Remove me")).toBeNull());
    expect(screen.getByText("Keep me")).toBeTruthy();
    expect(keepId).toBeTruthy();
  });

  it("the closeButton prop adds a per-toast dismiss button that works", async () => {
    render(<Toaster closeButton />);
    toast.error("Something broke");

    await waitFor(() => expect(screen.getByText("Something broke")).toBeTruthy());
    const closeButton = toasterRegion().querySelector(
      '[data-sonner-toast] button[aria-label="Close toast"]',
    );
    expect(closeButton).toBeTruthy();

    fireEvent.click(closeButton as Element);
    await waitFor(() =>
      expect(screen.queryByText("Something broke")).toBeNull(),
    );
  });
});