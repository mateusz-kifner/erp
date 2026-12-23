// Behavior tests for InputColor — the ColorPicker's main component.
//
// Covers what a user observes: the RGB/HSV readout inputs reflect the
// current color, editing a readout notifies onChange with the new color,
// the palette drawer opens and swatch clicks apply a color, the eyedropper
// button respects API support, and `disabled` locks the whole control.
// The picker needs @bluevoid/i18n (palette label), so everything renders
// inside TranslationsProvider.
//
// Note: no @testing-library/jest-dom in this package — assertions use bare
// vitest matchers on DOM properties/attributes.

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import tinycolor2 from "tinycolor2";

import { DEFAULT_LOCALE, getDictionary, TranslationsProvider } from "@bluevoid/i18n";

import InputColor from "./input-color";

afterEach(cleanup);

const RED = { h: 0, s: 1, v: 1, a: 1 } as const;

function renderPicker(props: { disabled?: boolean } = {}) {
  const onChange = vi.fn();
  render(
    <TranslationsProvider>
      <InputColor value={RED} onChange={onChange} disabled={props.disabled} />
    </TranslationsProvider>,
  );
  return onChange;
}

/** The readout input belonging to the label "R : " / "H : " / ... */
function readoutInput(letter: "R" | "G" | "B" | "A" | "H" | "S" | "V"): HTMLInputElement {
  // RTL's default normalizer trims/collapses the label text ("R : " -> "R :")
  const label = screen.getByText(new RegExp(`^${letter} :$`));
  return within(label as HTMLElement).getByRole("textbox") as HTMLInputElement;
}

function paletteButton(): HTMLButtonElement {
  return screen.getByRole("button", {
    name: getDictionary(DEFAULT_LOCALE).color_palette,
  }) as HTMLButtonElement;
}

describe("InputColor readouts", () => {
  it("shows the translated palette label and the color's RGB/HSV readouts", () => {
    renderPicker();
    expect(screen.getByText(getDictionary(DEFAULT_LOCALE).color_palette)).toBeTruthy();

    // pure red: R 255, G 0, B 0, A 100 — H 0, S 1, V 1
    expect(readoutInput("R").value).toBe("255");
    expect(readoutInput("G").value).toBe("0");
    expect(readoutInput("B").value).toBe("0");
    expect(readoutInput("A").value).toBe("100");
    expect(readoutInput("H").value).toBe("0");
    expect(readoutInput("S").value).toBe("1");
    expect(readoutInput("V").value).toBe("1");
  });

  it("editing a readout converts the color and notifies onChange", () => {
    const onChange = renderPicker();

    // red + full blue -> magenta (300deg)
    fireEvent.change(readoutInput("B"), { target: { value: "255" } });

    expect(onChange).toHaveBeenCalledTimes(1);
    // the picker's convention: ratio hue (300/360), s/v/a kept
    const notified = onChange.mock.calls[0]?.[0] as { h: number; s: number; v: number; a: number };
    expect(notified.h).toBeCloseTo(300 / 360, 5);
    expect(notified.s).toBeCloseTo(1, 5);
    expect(notified.v).toBeCloseTo(1, 5);
    // the readouts themselves update
    expect(readoutInput("B").value).toBe("255");
    expect(readoutInput("H").value).toBe("300");
  });

  it("disables the eyedropper button when the EyeDropper API is unavailable", () => {
    renderPicker();
    // jsdom has no window.EyeDropper -> mantine's useEyeDropper reports
    // unsupported -> the eyedropper Button renders disabled while the
    // palette toggle (next button in DOM order) stays enabled.
    const buttons = screen.getAllByRole("button") as HTMLButtonElement[];
    expect(buttons.length).toBe(2);
    expect(buttons[0]?.disabled).toBe(true); // eyedropper
    expect(buttons[1]?.disabled).toBe(false); // palette toggle
  });
});

describe("InputColor palette drawer", () => {
  it("opens on the palette label and applies a swatch click", () => {
    const onChange = renderPicker();

    // closed initially: no swatches in the document
    expect(document.querySelectorAll(".h-6.w-6.rounded").length).toBe(0);

    fireEvent.click(paletteButton());
    // opened: the full JHK/Tailwind swatch set is rendered
    const swatchCount = document.querySelectorAll(".h-6.w-6.rounded").length;
    expect(swatchCount).toBeGreaterThan(0);

    // click "Jhk Royal Blue" (#194E90) — located through its tooltip text,
    // the swatch div is SimpleTooltip's first child.
    const tooltipText = screen.getByText("Jhk Royal Blue");
    const swatch = tooltipText.parentElement?.firstElementChild as HTMLElement;
    expect(swatch.className).toContain("h-6");
    fireEvent.click(swatch);

    // onChange receives exactly tinycolor2's HSV of that hex (setHex path)
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(tinycolor2("#194E90").toHsv());
  });

  it("toggle closes the drawer but keeps the swatches mounted", () => {
    renderPicker();

    fireEvent.click(paletteButton()); // open
    expect(document.querySelectorAll(".h-6.w-6.rounded").length).toBeGreaterThan(0);
    fireEvent.click(paletteButton()); // close
    // The swatches stay mounted (swatchesLoaded latches true). Visual
    // hiding comes from the parent drawer's overflow-hidden + h-7, NOT from
    // a `hidden` class: ColorSwatches concatenates `relative${className}`,
    // so the closed state yields the single token "relativehidden" — a
    // verbatim-port quirk (same family as SimpleTooltip's position
    // concatenation). Asserted as-is, behavior preserved.
    const swatches = document.querySelectorAll<HTMLElement>(".h-6.w-6.rounded");
    expect(swatches.length).toBeGreaterThan(0);
    expect(swatches[0]?.closest('[class*="relativehidden"]')).toBeTruthy();
  });
});

describe("InputColor disabled", () => {
  it("locks every readout and the palette toggle", () => {
    renderPicker({ disabled: true });
    // R/G/B/A/H/V lock with the disabled prop...
    for (const letter of ["R", "G", "B", "A", "H", "V"] as const) {
      expect(readoutInput(letter).disabled).toBe(true);
    }
    // ...but the S readout omits `disabled` — a defect present in the legacy
    // apps/web InputColor verbatim (same line, same omission), ported as-is
    // per the stage-1 rule. Asserted as-is; reported in the stage report.
    expect(readoutInput("S").disabled).toBe(false);
    expect(paletteButton().disabled).toBe(true);
  });
});
