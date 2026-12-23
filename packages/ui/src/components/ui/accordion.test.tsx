// Behavior tests for the Accordion (radix accordion primitive 1.3.x).
// Observable contract: type="single" keeps at most one item open (its
// value/defaultValue are STRINGS, "" = nothing open; collapsible lets the
// last item close), type="multiple" allows any combination (array values),
// closed content leaves the DOM, and triggers carry aria-expanded/
// data-state.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "./accordion";

afterEach(cleanup);

function renderSingleAccordion(props: {
  collapsible?: boolean;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
} = {}) {
  const onValueChange = props.onValueChange ?? vi.fn();
  render(
    <Accordion
      type="single"
      collapsible={props.collapsible}
      defaultValue={props.defaultValue}
      value={props.value}
      onValueChange={onValueChange}
    >
      <AccordionItem value="item-1">
        <AccordionTrigger>Item 1</AccordionTrigger>
        <AccordionContent>content one</AccordionContent>
      </AccordionItem>
      <AccordionItem value="item-2">
        <AccordionTrigger>Item 2</AccordionTrigger>
        <AccordionContent>content two</AccordionContent>
      </AccordionItem>
    </Accordion>,
  );
  return { onValueChange };
}

function renderMultipleAccordion(props: {
  defaultValue?: string[];
  onValueChange?: (value: string[]) => void;
} = {}) {
  const onValueChange = props.onValueChange ?? vi.fn();
  render(
    <Accordion type="multiple" defaultValue={props.defaultValue} onValueChange={onValueChange}>
      <AccordionItem value="item-1">
        <AccordionTrigger>Item 1</AccordionTrigger>
        <AccordionContent>content one</AccordionContent>
      </AccordionItem>
      <AccordionItem value="item-2">
        <AccordionTrigger>Item 2</AccordionTrigger>
        <AccordionContent>content two</AccordionContent>
      </AccordionItem>
    </Accordion>,
  );
  return { onValueChange };
}

describe("Accordion type=single", () => {
  it("opens an item on trigger click and closes it on a second click (collapsible)", async () => {
    renderSingleAccordion({ collapsible: true });

    const trigger1 = screen.getByRole("button", { name: /Item 1/ });
    expect(trigger1.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("content one")).toBeNull();

    fireEvent.click(trigger1);
    expect(trigger1.getAttribute("aria-expanded")).toBe("true");
    expect(trigger1.getAttribute("data-state")).toBe("open");
    expect(screen.getByText("content one")).toBeTruthy();

    fireEvent.click(trigger1);
    await waitFor(() =>
      expect(screen.queryByText("content one")).toBeNull(),
    );
    expect(trigger1.getAttribute("data-state")).toBe("closed");
  });

  it("opens the defaultValue item on mount", () => {
    renderSingleAccordion({ defaultValue: "item-1" });
    expect(screen.getByText("content one")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Item 1/ }).getAttribute("aria-expanded"),
    ).toBe("true");
  });

  it("opening a second item closes the first", () => {
    renderSingleAccordion({ defaultValue: "item-1" });

    fireEvent.click(screen.getByRole("button", { name: /Item 2/ }));

    expect(screen.getByText("content two")).toBeTruthy();
    expect(screen.queryByText("content one")).toBeNull();
    expect(
      screen.getByRole("button", { name: /Item 1/ }).getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("without collapsible the open item cannot be closed by its own trigger", () => {
    renderSingleAccordion({ defaultValue: "item-1" });

    fireEvent.click(screen.getByRole("button", { name: /Item 1/ }));

    // still open — single mode only closes by opening another item
    expect(screen.getByText("content one")).toBeTruthy();
  });

  it("reports the newly open item (a string) through onValueChange", () => {
    const { onValueChange } = renderSingleAccordion({ collapsible: true });

    fireEvent.click(screen.getByRole("button", { name: /Item 2/ }));
    expect(onValueChange).toHaveBeenLastCalledWith("item-2");
  });

  it("controlled value ignores clicks unless the prop changes", () => {
    const { onValueChange } = renderSingleAccordion({ value: "" });

    fireEvent.click(screen.getByRole("button", { name: /Item 1/ }));
    expect(onValueChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("content one")).toBeNull();
  });
});

describe("Accordion type=multiple", () => {
  it("allows several items open at once", () => {
    renderMultipleAccordion({ defaultValue: ["item-1"] });

    fireEvent.click(screen.getByRole("button", { name: /Item 2/ }));

    expect(screen.getByText("content one")).toBeTruthy();
    expect(screen.getByText("content two")).toBeTruthy();
  });

  it("reports the open set as an array through onValueChange", () => {
    const { onValueChange } = renderMultipleAccordion();

    fireEvent.click(screen.getByRole("button", { name: /Item 2/ }));
    expect(onValueChange).toHaveBeenLastCalledWith(["item-2"]);
  });
});