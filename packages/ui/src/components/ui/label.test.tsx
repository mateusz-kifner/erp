// Behavior tests for the Label — its whole job is the accessible
// association between text and control: getByLabelText must find the
// control through it, both for htmlFor references and wrapping labels.

import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { Input } from "./input";
import { Label } from "./label";

afterEach(cleanup);

describe("Label", () => {
  it("associates with a control via htmlFor", () => {
    // useId keeps the id dynamic (biome's useUniqueElementIds rejects
    // static id literals)
    function WithId() {
      const id = React.useId();
      return (
        <div>
          <Label htmlFor={id}>Username</Label>
          <Input id={id} />
        </div>
      );
    }
    render(<WithId />);

    // the accessible-name query only succeeds if the association works
    expect(screen.getByLabelText("Username")).toBe(
      screen.getByRole("textbox"),
    );
  });

  it("associates with a wrapped control without htmlFor", () => {
    render(
      <Label>
        Wrapped
        <input data-testid="wrapped" />
      </Label>,
    );
    expect(screen.getByLabelText("Wrapped")).toBe(
      screen.getByTestId("wrapped"),
    );
  });

  it("carries the label slot and merges a custom className", () => {
    const { container } = render(<Label className="extra">x</Label>);
    const label = container.firstElementChild as HTMLElement;
    expect(label.tagName).toBe("LABEL");
    expect(label.getAttribute("data-slot")).toBe("label");
    expect(label.className).toContain("font-medium");
    expect(label.className).toContain("extra");
  });
});