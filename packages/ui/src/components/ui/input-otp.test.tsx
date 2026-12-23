// Behavior tests for InputOTP (input-otp library behind the shadcn
// wrapper). The observable contract: the library renders one visible slot
// per character plus a visually-hidden native input that owns the keyboard;
// focusing the input activates the first slot (with the fake caret), typing
// fills slots left-to-right and advances the active slot, onChange reports
// the raw value, onComplete fires once the code is full, backspacing (a
// shorter native value) clears slots, and `disabled` disables the hidden
// input. The separator part carries role="separator".
//
// jsdom note: input-otp positions its fake caret with
// document.elementFromPoint — stubbed in test-setup.ts (jsdom has no
// layout/elementFromPoint).

import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "./input-otp";

afterEach(cleanup);

/** input-otp syncs its per-slot active state on a tick after the native
 * input event — let one macrotask run before asserting data-active. */
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function renderOTP(props: {
  maxLength?: number;
  disabled?: boolean;
  onComplete?: (value: string) => void;
  onChange?: (value: string) => void;
} = {}) {
  const onComplete = props.onComplete ?? vi.fn();
  const onChange = props.onChange ?? vi.fn();
  render(
    <InputOTP
      maxLength={props.maxLength ?? 4}
      disabled={props.disabled}
      onComplete={onComplete}
      onChange={onChange}
    >
      <InputOTPGroup>
        <InputOTPSlot index={0} />
        <InputOTPSlot index={1} />
      </InputOTPGroup>
      <InputOTPSeparator />
      <InputOTPGroup>
        <InputOTPSlot index={2} />
        <InputOTPSlot index={3} />
      </InputOTPGroup>
    </InputOTP>,
  );
  return { onComplete, onChange };
}

function slots(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll('[data-slot="input-otp-slot"]'),
  ) as HTMLElement[];
}

function slotChars(): string[] {
  return slots().map((slot) =>
    // the char is the slot's direct text; the fake caret is an element child
    Array.from(slot.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join(""),
  );
}

function activeIndexes(): number[] {
  return slots()
    .map((slot, index) => (slot.getAttribute("data-active") === "true" ? index : -1))
    .filter((index) => index !== -1);
}

describe("InputOTP", () => {
  it("renders one slot per character plus the hidden native input", () => {
    renderOTP();
    expect(slots().length).toBe(4);
    expect(slots().every((slot) => slot.getAttribute("data-slot") === "input-otp-slot")).toBe(true);

    // the native input that owns the keyboard rides along, visually hidden
    const input = document.querySelector("input") as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.getAttribute("data-slot")).toBe("input-otp");
    expect(input.getAttribute("autocomplete")).toBe("one-time-code");
    expect(input.getAttribute("inputmode")).toBe("numeric");
  });

  it("the separator part carries role=separator", () => {
    renderOTP();
    const separator = document.querySelector('[data-slot="input-otp-separator"]');
    expect(separator).toBeTruthy();
    expect(separator?.getAttribute("role")).toBe("separator");
  });

  it("no slot is active until the input is focused; focus activates the first slot with a fake caret", () => {
    renderOTP();
    expect(activeIndexes()).toEqual([]);

    const input = document.querySelector("input") as HTMLInputElement;
    fireEvent.focus(input);

    expect(activeIndexes()).toEqual([0]);
    // the fake caret renders inside the active slot
    expect(slots()[0]?.querySelector(".animate-caret-blink")).toBeTruthy();
  });

  it("typing fills slots left-to-right, advances the active slot and reports onChange", async () => {
    const { onChange } = renderOTP();
    const input = document.querySelector("input") as HTMLInputElement;
    fireEvent.focus(input);

    fireEvent.change(input, { target: { value: "12" } });
    await settle();

    expect(slotChars()).toEqual(["1", "2", "", ""]);
    expect(activeIndexes()).toEqual([2]);
    expect(onChange).toHaveBeenLastCalledWith("12");
  });

  it("completing the code fires onComplete with the full value", () => {
    const { onComplete } = renderOTP();
    const input = document.querySelector("input") as HTMLInputElement;
    fireEvent.focus(input);

    fireEvent.change(input, { target: { value: "1234" } });

    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("1234");
    expect(slotChars()).toEqual(["1", "2", "3", "4"]);
  });

  it("backspacing (shorter native value) clears the trailing slots", async () => {
    renderOTP();
    const input = document.querySelector("input") as HTMLInputElement;
    fireEvent.focus(input);

    fireEvent.change(input, { target: { value: "12" } });
    await settle();
    expect(slotChars()).toEqual(["1", "2", "", ""]);

    fireEvent.change(input, { target: { value: "1" } });
    await settle();
    expect(slotChars()).toEqual(["1", "", "", ""]);
    expect(activeIndexes()).toEqual([1]);
  });

  it("clearing the input empties every slot", () => {
    renderOTP();
    const input = document.querySelector("input") as HTMLInputElement;
    fireEvent.focus(input);

    fireEvent.change(input, { target: { value: "12" } });
    fireEvent.change(input, { target: { value: "" } });

    expect(slotChars()).toEqual(["", "", "", ""]);
  });

  it("disabled disables the hidden input", () => {
    renderOTP({ disabled: true });
    const input = document.querySelector("input") as HTMLInputElement;
    expect(input.hasAttribute("disabled")).toBe(true);
  });
});
