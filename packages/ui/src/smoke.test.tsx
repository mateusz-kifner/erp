// Smoke-render proof for the @bluevoid/ui package (step 3, stage 1):
// - the whole export surface resolves and loads under jsdom,
// - a representative slice of the shadcn base set renders,
// - the TODO-named custom components (ColorPicker, MultiSelect, DisplayCell,
//   Pagination) render, including their real dependencies (mantine hooks,
//   tinycolor2, cmdk, @bluevoid/i18n).
//
// Deeper per-component coverage lands with the component-tests stage.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEFAULT_LOCALE, getDictionary, TranslationsProvider } from "@bluevoid/i18n";

import * as ui from "./index";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import InputColor from "./components/ui/color-picker/input-color";
import DisplayCell from "./components/ui/display-cell";
import { Input } from "./components/ui/input";
import { MultiSelect } from "./components/ui/multi-select";
import { Pagination } from "./components/ui/pagination";

afterEach(cleanup);

describe("export surface", () => {
  it("re-exports the base set and the custom components", () => {
    for (const name of [
      // base set (spot checks across the 46 ported components)
      "Button",
      "buttonVariants",
      "Dialog",
      "Sidebar",
      "Calendar",
      "Form",
      "Toaster",
      "Pagination",
      "usePaginationState",
      // customs named by the TODO
      "MultiSelect",
      "InputColor",
      "DisplayCell",
      "DisplayCellExpanding",
      "SimpleTooltip",
      // utils / hooks
      "cn",
      "equalHSV",
      "useIsMobile",
      "useColorScheme",
      "colorSchemes",
    ]) {
      expect(ui, `missing export: ${name}`).toHaveProperty(name);
    }
  });

  it("equalHSV keeps the legacy comparison semantics", () => {
    expect(
      ui.equalHSV(
        { h: 0.5, s: 0.25, v: 0.75, a: 1 },
        { h: 0.5, s: 0.25, v: 0.75, a: 1 },
      ),
    ).toBe(true);
    expect(
      ui.equalHSV(
        { h: 0.5, s: 0.25, v: 0.75, a: 1 },
        { h: 0.6, s: 0.25, v: 0.75, a: 1 },
      ),
    ).toBe(false);
  });
});

describe("shadcn base set (representative)", () => {
  it("renders a Button with its label", () => {
    render(<Button>Save</Button>);
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("renders an Input and a Badge", () => {
    render(
      <div>
        <Input placeholder="Email" />
        <Badge variant="secondary">draft</Badge>
      </div>,
    );
    expect(screen.getByPlaceholderText("Email")).toBeTruthy();
    expect(screen.getByText("draft")).toBeTruthy();
  });
});

describe("custom components named by the TODO", () => {
  it("renders DisplayCell with its content", () => {
    render(<DisplayCell>Cell content</DisplayCell>);
    expect(screen.getByText("Cell content")).toBeTruthy();
  });

  it("renders Pagination (mantine-backed) and pages through", () => {
    const onPageChange = vi.fn();
    render(
      <Pagination initialPage={1} totalPages={5} onPageChange={onPageChange} />,
    );
    expect(screen.getByRole("button", { name: "1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "5" })).toBeTruthy();
    expect(screen.getByLabelText("Go to previous page")).toBeTruthy();
    expect(screen.getByLabelText("Go to next page")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "2" }));
    expect(onPageChange).toHaveBeenCalledWith(2);
  });

  it("renders MultiSelect with its preselected badge and input", () => {
    render(<MultiSelect />);
    // FRAMEWORKS[4] ("astro") is preselected by the legacy example
    expect(screen.getByText("Astro")).toBeTruthy();
    expect(screen.getByPlaceholderText("Select frameworks...")).toBeTruthy();
  });

  it("renders InputColor (ColorPicker) with its translated palette label", () => {
    const onChange = vi.fn();
    render(
      <TranslationsProvider>
        <InputColor value={{ h: 0, s: 1, v: 1, a: 1 }} onChange={onChange} />
      </TranslationsProvider>,
    );
    // The provider defaults to DEFAULT_LOCALE ("pl") — assert against the
    // dictionary the component actually resolves, not a hardcoded locale.
    expect(screen.getByText(getDictionary(DEFAULT_LOCALE).color_palette)).toBeTruthy();
    // pure red: the R readout input renders "255"
    expect(screen.getByDisplayValue("255")).toBeTruthy();
  });
});