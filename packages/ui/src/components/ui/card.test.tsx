// Behavior tests for the Card compound: slot contracts, composition and
// className merging (the card is pure presentational — no state).

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./card";

afterEach(cleanup);

describe("Card", () => {
  it("renders the full compound with its slot contracts", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Card title</CardTitle>
          <CardDescription>Card description</CardDescription>
          <CardAction>
            <button type="button">act</button>
          </CardAction>
        </CardHeader>
        <CardContent>Card content</CardContent>
        <CardFooter>Card footer</CardFooter>
      </Card>,
    );

    const slots = [
      "card",
      "card-header",
      "card-title",
      "card-description",
      "card-action",
      "card-content",
      "card-footer",
    ];
    for (const slot of slots) {
      expect(document.querySelector(`[data-slot="${slot}"]`)).toBeTruthy();
    }

    expect(screen.getByText("Card title")).toBeTruthy();
    expect(screen.getByText("Card description")).toBeTruthy();
    expect(screen.getByText("Card content")).toBeTruthy();
    expect(screen.getByText("Card footer")).toBeTruthy();
    // the action slot hosts consumer content
    expect(screen.getByRole("button", { name: "act" })).toBeTruthy();
  });

  it("merges a custom className onto the base card classes", () => {
    render(<Card className="custom-card">x</Card>);
    const card = document.querySelector('[data-slot="card"]') as HTMLElement;
    expect(card.className).toContain("custom-card");
    // base classes survive the merge (tailwind-merge keeps both)
    expect(card.className).toContain("rounded-xl");
  });

  it("forwards native div props", () => {
    render(
      <Card data-testid="the-card" aria-label="a card">
        x
      </Card>,
    );
    const card = screen.getByTestId("the-card");
    expect(card.getAttribute("aria-label")).toBe("a card");
  });
});
