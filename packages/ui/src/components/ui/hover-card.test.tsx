// Behavior tests for the HoverCard (radix hover-card primitive). The
// observable contract: the portal content is absent until the trigger is
// hovered/focused (after openDelay), reports data-state="open" with the
// default align, Escape dismisses immediately, pointerleave dismisses after
// closeDelay, and blur alone does NOT dismiss (hover cards linger — asserted
// as-is). Opens always go through a setTimeout(openDelay) macrotask even at
// openDelay=0 (radix hover-card implementation), so tests settle one
// macrotask after each open trigger.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "./hover-card";

afterEach(cleanup);

/** Let one macrotask run: the hover-card open is scheduled via
 * setTimeout(openDelay), so even openDelay=0 needs a tick. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderHoverCard(props: {
  openDelay?: number;
  closeDelay?: number;
  open?: boolean;
} = {}) {
  render(
    <HoverCard
      openDelay={props.openDelay}
      closeDelay={props.closeDelay}
      open={props.open}
    >
      <HoverCardTrigger asChild>
        <button type="button">hover target</button>
      </HoverCardTrigger>
      <HoverCardContent>
        <p>hover card content</p>
      </HoverCardContent>
    </HoverCard>,
  );
}

function content() {
  return document.querySelector('[data-slot="hover-card-content"]');
}

describe("HoverCard", () => {
  it("keeps the content out of the DOM until the trigger is focused (openDelay=0)", async () => {
    renderHoverCard({ openDelay: 0 });
    expect(content()).toBeNull();

    fireEvent.focus(screen.getByRole("button", { name: "hover target" }));
    await settle();

    expect(content()).toBeTruthy();
    expect(screen.getByText("hover card content")).toBeTruthy();
  });

  it("opens on pointerEnter over the trigger", async () => {
    renderHoverCard({ openDelay: 0 });
    const trigger = screen.getByRole("button", { name: "hover target" });
    expect(content()).toBeNull();

    fireEvent.pointerEnter(trigger);
    await settle();

    expect(content()).toBeTruthy();
  });

  it("the open content carries data-state=open, the default align, and the trigger flips state", async () => {
    renderHoverCard({ openDelay: 0 });
    const trigger = screen.getByRole("button", { name: "hover target" });
    fireEvent.focus(trigger);
    await settle();

    const el = content() as HTMLElement;
    expect(el.getAttribute("data-state")).toBe("open");
    // the wrapper defaults align="center" sideOffset=4; the side is
    // placement-dependent, jsdom reports the fallback side
    expect(el.getAttribute("data-align")).toBe("center");
    expect(el.getAttribute("data-side")).toBeTruthy();
    expect(trigger.getAttribute("data-state")).toBe("open");
  });

  it("Escape dismisses immediately", async () => {
    renderHoverCard({ openDelay: 0 });
    fireEvent.focus(screen.getByRole("button", { name: "hover target" }));
    await settle();
    expect(content()).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    await settle();

    expect(content()).toBeNull();
  });

  it("pointerleave dismisses only after closeDelay (default 300ms)", async () => {
    vi.useFakeTimers();
    try {
      renderHoverCard({ openDelay: 0 });
      const trigger = screen.getByRole("button", { name: "hover target" });
      fireEvent.focus(trigger);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(content()).toBeTruthy();

      fireEvent.pointerLeave(trigger);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
      // still lingering inside the close delay
      expect(content()).toBeTruthy();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(content()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("blur alone does NOT dismiss the card (lingering hover card — asserted as-is)", async () => {
    renderHoverCard({ openDelay: 0 });
    const trigger = screen.getByRole("button", { name: "hover target" });
    fireEvent.focus(trigger);
    await settle();
    expect(content()).toBeTruthy();

    fireEvent.blur(trigger);
    await settle();

    // unlike Tooltip (which closes on blur), the hover card stays open until
    // pointerleave/Escape — radix's hover-card behavior
    expect(content()).toBeTruthy();
  });

  it("the default openDelay keeps the content hidden right after focus, then shows it", async () => {
    vi.useFakeTimers();
    try {
      renderHoverCard();
      fireEvent.focus(screen.getByRole("button", { name: "hover target" }));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
      expect(content()).toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(700);
      });
      expect(content()).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("controlled open renders the content without any interaction", () => {
    renderHoverCard({ open: true });
    expect(content()).toBeTruthy();
    expect(screen.getByText("hover card content")).toBeTruthy();
  });
});
