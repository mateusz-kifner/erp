/**
 * @bluevoid/ui — shared UI components (shadcn-based), reused by future
 * sub-apps (TODO target layout, step 3).
 *
 * The base set is ported from charger-configurator (the TODO-named
 * reference): shadcn new-york style, Tailwind 4 CSS variables, tabler icons.
 * Custom components named by the TODO (ColorPicker, MultiSelect,
 * DisplayCell, Pagination) are ported faithfully — see README.md for the
 * full inventory, provenance and placement decisions.
 *
 * Theming: import `@bluevoid/ui/theme.css` after `tailwindcss` in the
 * consuming app's stylesheet (Tailwind 4 required).
 */

// ---------------------------------------------------------------------------
// shadcn base set (charger-configurator reference, new-york style)
// ---------------------------------------------------------------------------

export * from "./components/ui/accordion";
export * from "./components/ui/alert";
export * from "./components/ui/alert-dialog";
export * from "./components/ui/aspect-ratio";
export * from "./components/ui/avatar";
export * from "./components/ui/badge";
export * from "./components/ui/breadcrumb";
export * from "./components/ui/button";
export * from "./components/ui/calendar";
export * from "./components/ui/card";
export * from "./components/ui/carousel";
export * from "./components/ui/checkbox";
export * from "./components/ui/collapsible";
export * from "./components/ui/command";
export * from "./components/ui/context-menu";
export * from "./components/ui/dialog";
export * from "./components/ui/drawer";
export * from "./components/ui/dropdown-menu";
export * from "./components/ui/form";
export * from "./components/ui/hover-card";
export * from "./components/ui/input";
export * from "./components/ui/input-otp";
export * from "./components/ui/label";
export * from "./components/ui/menubar";
export * from "./components/ui/navigation-menu";
// Pagination is the reference's custom mantine-backed control (named by the
// TODO); it ships the compound parts + the usePaginationState hook.
export * from "./components/ui/pagination";
export * from "./components/ui/popover";
export * from "./components/ui/progress";
export * from "./components/ui/radio-group";
export * from "./components/ui/resizable";
export * from "./components/ui/scroll-area";
export * from "./components/ui/select";
export * from "./components/ui/separator";
export * from "./components/ui/sheet";
export * from "./components/ui/sidebar";
export * from "./components/ui/skeleton";
export * from "./components/ui/slider";
export * from "./components/ui/sonner";
export * from "./components/ui/switch";
export * from "./components/ui/table";
export * from "./components/ui/tabs";
export * from "./components/ui/textarea";
export * from "./components/ui/toggle";
export * from "./components/ui/toggle-group";
export * from "./components/ui/tooltip";

// ---------------------------------------------------------------------------
// Custom components (TODO-named) + their support exports
// ---------------------------------------------------------------------------

export { default as useColorScheme, colorSchemes } from "./components/ui/use-color-scheme";

export {
  default as DisplayCell,
  type DisplayCellProps,
} from "./components/ui/display-cell";
export { default as DisplayCellExpanding } from "./components/ui/display-cell-expanding";
export {
  default as SimpleTooltip,
  type SimpleTooltipProps,
} from "./components/ui/simple-tooltip";

// MultiSelect: the working port of the legacy commented-out "FancyMultiSelect"
// example (see the file header + README).
export { MultiSelect } from "./components/ui/multi-select";

// ColorPicker — the color-picker module ported from apps/web; InputColor is
// the main component (what the legacy EditableColor consumes).
export {
  default as InputColor,
  type InputColorProps,
} from "./components/ui/color-picker/input-color";
export {
  default as ColorArea,
  type ColorAreaProps,
} from "./components/ui/color-picker/color-area";
export {
  default as ColorSwatches,
  type ColorSwatchesProps,
} from "./components/ui/color-picker/color-swatches";
export { default as HueSlider } from "./components/ui/color-picker/hue-slider";
export { default as AlphaSlider } from "./components/ui/color-picker/alpha-slider";
export { default as useColor } from "./components/ui/color-picker/use-color";

// ---------------------------------------------------------------------------
// Utils / hooks
// ---------------------------------------------------------------------------

export { cn } from "./lib/utils";
export { default as equalHSV } from "./utils/equalHSV";
export { useIsMobile } from "./hooks/use-mobile";