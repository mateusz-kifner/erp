// Behavior tests for MultiSelect — the Command+Badge multi-select.
//
// Covers the full user loop: the preselected badge, opening the option
// list on focus, selecting an option (badge added, input cleared),
// removing via the badge X (click and Enter), Backspace removing the last
// selection, cmdk search filtering the list, and Escape closing the list.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MultiSelect } from "./multi-select";

afterEach(cleanup);

function setup() {
  render(<MultiSelect />);
  const input = screen.getByPlaceholderText("Select frameworks...");
  return { input };
}

// Native focus/blur must run inside act(): IS_REACT_ACT_ENVIRONMENT defers
// React's state updates otherwise, and jsdom only fires the blur/focusout
// events React listens for when the element is genuinely focused.
function focusInput(input: HTMLElement): void {
  act(() => {
    (input as HTMLInputElement).focus();
  });
}

/** The option list container (only present while open). */
function optionList(): HTMLElement | null {
  return document.querySelector('[cmdk-group]')?.parentElement ?? null;
}

function visibleOptions(): string[] {
  // cmdk unmounts non-matching items when filtering (no hidden attribute),
  // so every [cmdk-item] in the document is a visible option.
  return Array.from(document.querySelectorAll<HTMLElement>("[cmdk-item]")).map(
    (item) => (item.textContent ?? "").trim(),
  );
}

/** The rendered selection badges (data-slot="badge"), as text. */
function badges(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-slot=badge]")).map(
    (b) => (b.textContent ?? "").trim(),
  );
}

describe("MultiSelect", () => {
  it("starts with the legacy preselected badge and a closed list", () => {
    setup();
    // FRAMEWORKS[4] ("astro") is preselected by the ported example
    expect(badges()).toEqual(["Astro"]);
    // list only opens on focus
    expect(optionList()).toBeNull();
  });

  it("focus opens the list with every unselected framework", () => {
    const { input } = setup();
    focusInput(input); // real focus: React onFocus -> setOpen(true)

    expect(optionList()).toBeTruthy();
    const options = visibleOptions();
    expect(options).toContain("Next.js");
    expect(options).toContain("Sveltekit");
    expect(options).toContain("Wordpress");
    // Astro is already selected -> not offered again
    expect(options).not.toContain("Astro");
    expect(options.length).toBe(7);
  });

  it("selecting an option adds its badge and clears the input", () => {
    const { input } = setup();
    focusInput(input);

    fireEvent.click(screen.getByText("Next.js"));

    expect(badges()).toContain("Next.js"); // badge now rendered
    expect(badges()).toContain("Astro"); // preselection kept
    expect((input as HTMLInputElement).value).toBe(""); // input cleared
    // the selected option leaves the list
    expect(visibleOptions()).not.toContain("Next.js");
  });

  it("the badge X removes the selection (click and Enter)", () => {
    setup();
    // the Astro badge's X button: the button inside the badge
    const astroBadge = screen.getByText("Astro").closest("span");
    const xButton = astroBadge?.querySelector("button");
    expect(xButton).toBeTruthy();

    fireEvent.keyDown(xButton as Element, { key: "Enter" });
    expect(badges()).not.toContain("Astro");

    // select one more, then remove via click. Note: the dropdown is closed
    // here, so a removal makes the framework re-appear as an *option* —
    // assertions target the badges, not raw text.
    const input = screen.getByPlaceholderText("Select frameworks...");
    focusInput(input);
    fireEvent.click(screen.getByText("Sveltekit"));
    expect(badges()).toContain("Sveltekit");

    const svelteBadge = screen
      .getByText("Sveltekit")
      .closest('[data-slot="badge"]');
    expect(svelteBadge).toBeTruthy();
    fireEvent.click(svelteBadge?.querySelector("button") as Element);
    expect(badges()).not.toContain("Sveltekit");
  });

  it("Backspace with an empty input removes the last selection", () => {
    const { input } = setup();
    focusInput(input);
    fireEvent.click(screen.getByText("Next.js"));
    // selected: [astro, next.js]
    expect(badges()).toContain("Astro");
    expect(badges()).toContain("Next.js");

    fireEvent.keyDown(input, { key: "Backspace" });
    // last one (Next.js) pops off; the preselection remains
    expect(badges()).not.toContain("Next.js");
    expect(badges()).toContain("Astro");

    // one more Backspace empties the selection entirely
    fireEvent.keyDown(input, { key: "Backspace" });
    expect(badges()).not.toContain("Astro");
  });

  it("Backspace does nothing while the input has text", () => {
    const { input } = setup();
    fireEvent.change(input, { target: { value: "x" } });
    fireEvent.keyDown(input, { key: "Backspace" });
    // Astro (the only selection) survives
    expect(badges()).toContain("Astro");
  });

  it("search filters the option list", () => {
    const { input } = setup();
    focusInput(input);
    expect(visibleOptions().length).toBe(7);

    fireEvent.change(input, { target: { value: "svelte" } });
    const options = visibleOptions();
    expect(options).toEqual(["Sveltekit"]);
  });

  it("Escape blurs the input and closes the list", () => {
    const { input } = setup();
    focusInput(input);
    expect(optionList()).toBeTruthy();

    // the component's Escape handler calls input.blur(); with a genuinely
    // focused input jsdom fires the blur/focusout React listens for, so the
    // list closes exactly like in a browser.
    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.activeElement).not.toBe(input);
    expect(optionList()).toBeNull();
  });
});
