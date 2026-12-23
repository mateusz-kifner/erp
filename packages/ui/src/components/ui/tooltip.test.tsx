// Behavior tests for the Tooltip (radix tooltip primitive; the exported
// Tooltip self-wraps a TooltipProvider with delayDuration=0, so hover/focus
// feedback is immediate in tests). Observable contract: the content is
// absent while closed, appears on trigger focus, links itself to the
// trigger via aria-describedby, and disappears on blur; the controlled
// `open` prop renders it without interaction.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./tooltip";

afterEach(cleanup);

function renderTooltip(props: { open?: boolean } = {}) {
  render(
    <TooltipProvider>
      <Tooltip {...(props.open === undefined ? {} : { open: props.open })}>
        <TooltipTrigger asChild>
          <button type="button">hover target</button>
        </TooltipTrigger>
        <TooltipContent>
          <p>tooltip content</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>,
  );
}

describe("Tooltip", () => {
  it("renders no content until the trigger is focused", () => {
    renderTooltip();
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.focus(screen.getByRole("button", { name: "hover target" }));

    expect(screen.getByRole("tooltip")).toBeTruthy();
    expect(screen.getByText("tooltip content")).toBeTruthy();
  });

  it("links the content to the trigger while open (aria-describedby)", async () => {
    renderTooltip();
    const trigger = screen.getByRole("button", { name: "hover target" });

    fireEvent.focus(trigger);
    await waitFor(() => {
      expect(trigger.getAttribute("aria-describedby")).toBeTruthy();
    });

    const describedBy = trigger.getAttribute("aria-describedby") as string;
    const content = screen.getByRole("tooltip");
    expect(content.id).toBe(describedBy);

    fireEvent.blur(trigger);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
    expect(trigger.hasAttribute("aria-describedby")).toBe(false);
  });

  it("hides the content again on blur", async () => {
    renderTooltip();
    const trigger = screen.getByRole("button", { name: "hover target" });

    fireEvent.focus(trigger);
    await waitFor(() => expect(screen.getByRole("tooltip")).toBeTruthy());

    fireEvent.blur(trigger);
    await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
  });

  it("controlled open renders the content without any interaction", () => {
    renderTooltip({ open: true });
    expect(screen.getByRole("tooltip")).toBeTruthy();
    expect(screen.getByText("tooltip content")).toBeTruthy();
  });

  it("stays closed when the trigger is only clicked (no click behavior)", () => {
    // radix tooltips are hover/focus affordances, not click toggles
    renderTooltip();
    fireEvent.click(screen.getByRole("button", { name: "hover target" }));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});