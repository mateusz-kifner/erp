// Behavior tests for the Skeleton placeholder: slot contract + className
// merging (purely presentational).

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Skeleton } from "./skeleton";

afterEach(cleanup);

describe("Skeleton", () => {
  it("renders the placeholder with its slot and animation classes", () => {
    render(<Skeleton data-testid="sk" className="h-4 w-40" />);
    const sk = document.querySelector('[data-slot="skeleton"]') as HTMLElement;
    expect(sk).toBeTruthy();
    expect(sk.getAttribute("data-testid")).toBe("sk");
    expect(sk.className).toContain("animate-pulse");
    expect(sk.className).toContain("bg-accent");
  });

  it("merges a custom className", () => {
    render(<Skeleton className="rounded-full" />);
    const sk = document.querySelector(
      '[data-slot="skeleton"]',
    ) as HTMLElement;
    expect(sk.className).toContain("rounded-full");
  });
});
