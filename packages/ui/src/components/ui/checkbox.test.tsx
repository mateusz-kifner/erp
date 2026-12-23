// Behavior tests for the Checkbox (radix checkbox primitive). Observable
// contract: role=checkbox with data-state checked/unchecked/indeterminate,
// click toggles uncontrolled state and reports through onCheckedChange,
// controlled state only moves via the prop, and disabled blocks toggling.

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Checkbox } from "./checkbox";

afterEach(cleanup);

describe("Checkbox", () => {
  it("starts unchecked and toggles to checked on click", () => {
    const onCheckedChange = vi.fn();
    render(<Checkbox onCheckedChange={onCheckedChange} aria-label="accept" />);

    const box = screen.getByRole("checkbox", { name: "accept" });
    expect(box.getAttribute("data-state")).toBe("unchecked");
    expect(box.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(box);
    // radix reports the new boolean checked state (data-state carries the
    // checked/unchecked/indeterminate string)
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
    expect(box.getAttribute("data-state")).toBe("checked");
    expect(box.getAttribute("aria-checked")).toBe("true");

    // toggling back
    fireEvent.click(box);
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
    expect(box.getAttribute("data-state")).toBe("unchecked");
  });

  it("indeterminate renders as mixed and resolves to checked on click", () => {
    const onCheckedChange = vi.fn();
    render(
      <Checkbox
        checked="indeterminate"
        onCheckedChange={onCheckedChange}
        aria-label="parent"
      />,
    );
    const box = screen.getByRole("checkbox", { name: "parent" });
    expect(box.getAttribute("data-state")).toBe("indeterminate");
    expect(box.getAttribute("aria-checked")).toBe("mixed");

    fireEvent.click(box);
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
  });

  it("controlled mode ignores clicks unless the prop changes", () => {
    const onCheckedChange = vi.fn();
    render(
      <Checkbox checked onCheckedChange={onCheckedChange} aria-label="locked" />,
    );
    const box = screen.getByRole("checkbox", { name: "locked" });
    expect(box.getAttribute("data-state")).toBe("checked");

    fireEvent.click(box);
    expect(onCheckedChange).toHaveBeenLastCalledWith(false);
    // still checked — the prop never moved
    expect(box.getAttribute("data-state")).toBe("checked");
  });

  it("disabled blocks interaction", () => {
    const onCheckedChange = vi.fn();
    render(
      <Checkbox disabled onCheckedChange={onCheckedChange} aria-label="off" />,
    );
    const box = screen.getByRole("checkbox", { name: "off" });
    // radix marks disabled checkboxes natively (no aria-disabled attribute)
    expect((box as HTMLButtonElement).disabled).toBe(true);
    expect(box.getAttribute("data-disabled")).toBe("");

    fireEvent.click(box);
    expect(onCheckedChange).not.toHaveBeenCalled();
    expect(box.getAttribute("data-state")).toBe("unchecked");
  });

  it("shows the check indicator only while checked", async () => {
    render(<Checkbox defaultChecked aria-label="on" />);
    // the Indicator is only mounted in the checked state
    expect(
      document.querySelector('[data-slot="checkbox-indicator"]'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("checkbox", { name: "on" }));
    // Presence unmounts it (immediately in jsdom, but assert via waitFor)
    await waitFor(() =>
      expect(
        document.querySelector('[data-slot="checkbox-indicator"]'),
      ).toBeNull(),
    );
  });
});