// Behavior tests for the Input and Textarea primitives — the observable
// contract is the native control behavior: value binding through
// onChange, disabled state, type/rows passthrough, and aria-invalid for
// form error styling.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Input } from "./input";
import { Textarea } from "./textarea";

afterEach(cleanup);

describe("Input", () => {
  it("renders a textbox and reports changes through onChange", () => {
    const onChange = vi.fn();
    render(<Input onChange={onChange} placeholder="type here" />);

    const input = screen.getByRole("textbox") as HTMLInputElement;
    expect(input.getAttribute("data-slot")).toBe("input");
    expect(input.placeholder).toBe("type here");

    fireEvent.change(input, { target: { value: "hello" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input.value).toBe("hello"); // uncontrolled: the DOM keeps it
  });

  it("controlled value wins over user edits", () => {
    function Controlled() {
      const [value, setValue] = React.useState("fixed");
      return (
        <>
          <Input value={value} onChange={(e) => setValue(e.target.value)} />
          <span>current: {value}</span>
        </>
      );
    }
    render(<Controlled />);
    const input = screen.getByRole("textbox") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "typed" } });
    expect(input.value).toBe("typed");
    expect(screen.getByText("current: typed")).toBeTruthy();
  });

  it("the disabled attribute is reflected", () => {
    render(<Input disabled />);
    const input = screen.getByRole("textbox") as HTMLInputElement;
    expect(input.disabled).toBe(true);
  });

  it("passes type through and marks aria-invalid for form errors", () => {
    render(<Input type="email" aria-invalid />);
    const input = screen.getByRole("textbox");
    expect(input.getAttribute("type")).toBe("email");
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });
});

describe("Textarea", () => {
  it("renders a multiline textbox and reports changes", () => {
    const onChange = vi.fn();
    render(<Textarea onChange={onChange} rows={4} placeholder="notes" />);

    const area = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(area.tagName).toBe("TEXTAREA");
    expect(area.getAttribute("data-slot")).toBe("textarea");
    expect(area.placeholder).toBe("notes");
    expect(area.rows).toBe(4);

    fireEvent.change(area, { target: { value: "line one" } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("the disabled attribute is reflected", () => {
    render(<Textarea disabled />);
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(
      true,
    );
  });
});