// Behavior tests for the Button — variants/sizes are class contracts, but
// the observable ones (disabled, asChild composition, type passthrough,
// click handling) are asserted as behavior.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Button, buttonVariants } from "./button";

afterEach(cleanup);

describe("Button", () => {
  it("renders its children and the default variant classes", () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole("button", { name: "Click me" });
    expect(button.tagName).toBe("BUTTON");
    expect(button.className).toContain("bg-primary"); // default variant
    expect(button.className).toContain("h-9"); // default size
  });

  it("applies the destructive variant and small size classes", () => {
    render(
      <Button variant="destructive" size="sm">
        Delete
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Delete" });
    expect(button.className).toContain("bg-destructive");
    expect(button.className).toContain("h-8");
  });

  it("the native disabled attribute blocks clicks", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Nope
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Nope" });
    expect(button.hasAttribute("disabled")).toBe(true);

    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("forwards clicks and an explicit type", () => {
    const onClick = vi.fn();
    render(
      <Button type="submit" onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Save" });
    expect(button.getAttribute("type")).toBe("submit");

    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("asChild composes the button classes onto the child element", () => {
    render(
      <Button asChild variant="outline">
        <a href="/docs">Documentation</a>
      </Button>,
    );
    const link = screen.getByRole("link", { name: "Documentation" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("data-slot")).toBe("button");
    expect(link.className).toContain("border"); // outline variant
    // no native button leaked into the DOM
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("buttonVariants is a pure class composer for the same contract", () => {
    const classes = buttonVariants({ variant: "secondary", size: "lg" });
    expect(classes).toContain("bg-secondary");
    expect(classes).toContain("h-10");
    // defaults when nothing is passed
    expect(buttonVariants()).toContain("bg-primary");
  });
});