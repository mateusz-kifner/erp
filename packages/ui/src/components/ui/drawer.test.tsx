// Behavior tests for the Drawer (vaul 1.1 behind shadcn's Drawer). The
// observable contract: nothing renders until the trigger opens it, then a
// role=dialog portal carries the title/description/body with
// data-state="open" and the direction attribute (default "bottom"); the
// trigger flips aria-haspopup="dialog"/aria-expanded/data-state; Escape and
// DrawerClose both dismiss while reporting through onOpenChange; the
// `direction` prop moves the drawer.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "./drawer";

afterEach(cleanup);

/** Let one macrotask run: vaul animates its portal in, so assertions after
 * opening settle one tick. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderDrawer(props: {
  direction?: "top" | "right" | "bottom" | "left";
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const onOpenChange = props.onOpenChange ?? vi.fn();
  render(
    <Drawer
      direction={props.direction}
      open={props.open}
      onOpenChange={onOpenChange}
    >
      <DrawerTrigger asChild>
        <button type="button">open drawer</button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Drawer title</DrawerTitle>
          <DrawerDescription>Drawer description</DrawerDescription>
        </DrawerHeader>
        <p>drawer body</p>
        <DrawerFooter>
          <DrawerClose asChild>
            <button type="button">footer close</button>
          </DrawerClose>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>,
  );
  return { onOpenChange };
}

describe("Drawer", () => {
  it("stays closed until the trigger is clicked, then renders the dialog portal", async () => {
    renderDrawer();
    const trigger = screen.getByRole("button", { name: "open drawer" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("data-state")).toBe("closed");

    fireEvent.click(trigger);
    await settle();

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(dialog.getAttribute("data-state")).toBe("open");
    expect(dialog.getAttribute("data-slot")).toBe("drawer-content");
    expect(screen.getByText("Drawer title")).toBeTruthy();
    expect(screen.getByText("Drawer description")).toBeTruthy();
    expect(screen.getByText("drawer body")).toBeTruthy();

    // the trigger now reports the open drawer
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("data-state")).toBe("open");
  });

  it("defaults to the bottom direction", async () => {
    renderDrawer();
    fireEvent.click(screen.getByRole("button", { name: "open drawer" }));
    await settle();

    expect(screen.getByRole("dialog").getAttribute("data-vaul-drawer-direction")).toBe(
      "bottom",
    );
  });

  it("the direction prop moves the drawer", async () => {
    renderDrawer({ direction: "top" });
    fireEvent.click(screen.getByRole("button", { name: "open drawer" }));
    await settle();

    expect(screen.getByRole("dialog").getAttribute("data-vaul-drawer-direction")).toBe(
      "top",
    );
  });

  it("reports open through onOpenChange and closes on Escape reporting false", async () => {
    const { onOpenChange } = renderDrawer();
    fireEvent.click(screen.getByRole("button", { name: "open drawer" }));
    await settle();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("DrawerClose dismisses", async () => {
    const { onOpenChange } = renderDrawer();
    fireEvent.click(screen.getByRole("button", { name: "open drawer" }));
    await settle();

    fireEvent.click(screen.getByRole("button", { name: "footer close" }));
    await settle();

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("controlled open renders without interaction", async () => {
    renderDrawer({ open: true });
    await settle();

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("drawer body")).toBeTruthy();
  });
});
