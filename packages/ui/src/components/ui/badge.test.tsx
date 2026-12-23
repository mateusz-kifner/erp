// Behavior tests for the Badge: the cva variant contract (default class
// sets), asChild rendering through Slot, and className merging.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Badge } from "./badge";

afterEach(cleanup);

describe("Badge", () => {
  it("defaults to the default variant", () => {
    render(<Badge>new</Badge>);
    const badge = screen.getByText("new");
    expect(badge.getAttribute("data-slot")).toBe("badge");
    expect(badge.className).toContain("bg-primary");
    expect(badge.className).toContain("text-primary-foreground");
  });

  it.each([
    ["secondary", "bg-secondary"],
    ["destructive", "bg-destructive"],
    ["outline", "text-foreground"],
  ] as const)("the %s variant swaps the color classes", (variant, expectedClass) => {
    render(<Badge variant={variant}>{variant}</Badge>);
    const badge = screen.getByText(variant);
    expect(badge.className).toContain(expectedClass);
  });

  it("asChild renders the child element with the badge contract", () => {
    render(
      <Badge asChild variant="outline">
        <a href="/link">badge link</a>
      </Badge>,
    );
    const link = screen.getByRole("link", { name: "badge link" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("data-slot")).toBe("badge");
    expect(link.className).toContain("text-foreground");
  });

  it("merges a custom className", () => {
    render(<Badge className="extra">x</Badge>);
    const badge = screen.getByText("x");
    expect(badge.className).toContain("extra");
    expect(badge.className).toContain("rounded-md");
  });
});
