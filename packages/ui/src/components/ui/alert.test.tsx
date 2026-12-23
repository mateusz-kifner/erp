// Behavior tests for the Alert: role="alert" is part of the contract, the
// variant swaps the color classes, and title/description carry their slots.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Alert, AlertDescription, AlertTitle } from "./alert";

afterEach(cleanup);

describe("Alert", () => {
  it("always carries role=alert with the title/description slots", () => {
    render(
      <Alert>
        <AlertTitle>Heads up</AlertTitle>
        <AlertDescription>Something to know</AlertDescription>
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.getAttribute("data-slot")).toBe("alert");
    expect(screen.getByText("Heads up").closest('[data-slot="alert-title"]')).toBeTruthy();
    expect(
      screen.getByText("Something to know").closest('[data-slot="alert-description"]'),
    ).toBeTruthy();
  });

  it("defaults to the default variant", () => {
    render(
      <Alert>
        <AlertTitle>x</AlertTitle>
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.className).toContain("bg-card");
    expect(alert.className).not.toContain("text-destructive");
  });

  it("the destructive variant applies the destructive color classes", () => {
    render(
      <Alert variant="destructive">
        <AlertTitle>Boom</AlertTitle>
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.className).toContain("text-destructive");
  });

  it("merges a custom className", () => {
    render(
      <Alert className="extra">
        <AlertTitle>x</AlertTitle>
      </Alert>,
    );
    const alert = screen.getByRole("alert");
    expect(alert.className).toContain("extra");
    expect(alert.className).toContain("rounded-lg");
  });
});
