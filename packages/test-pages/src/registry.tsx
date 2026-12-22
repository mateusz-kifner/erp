import type { ComponentType } from "react"

import TestAccordion from "./pages/accordion"
import TestAlert from "./pages/alert"
import TestAlertDialog from "./pages/alert-dialog"
import TestAspectRatio from "./pages/aspect-ratio"
import TestAvatar from "./pages/avatar"
import TestBadge from "./pages/badge"
import TestBreadcrumb from "./pages/breadcrumb"
import TestButton from "./pages/button"
import TestCalendar from "./pages/calendar"
import TestCard from "./pages/card"
import TestCarousel from "./pages/carousel"
import TestCheckbox from "./pages/checkbox"
import TestCollapsible from "./pages/collapsible"
import TestColorPicker from "./pages/color-picker"
import TestCommand from "./pages/command"
import TestContextMenu from "./pages/context-menu"
import TestDialog from "./pages/dialog"
import TestDisplayCell from "./pages/display-cell"
import TestDisplayCellExpanding from "./pages/display-cell-expanding"
import TestDrawer from "./pages/drawer"
import TestDropdownMenu from "./pages/dropdown-menu"
import TestForm from "./pages/form"
import TestHoverCard from "./pages/hover-card"
import TestInput from "./pages/input"
import TestInputOtp from "./pages/input-otp"
import TestLabel from "./pages/label"
import TestMenubar from "./pages/menubar"
import TestMultiSelect from "./pages/multi-select"
import TestNavigationMenu from "./pages/navigation-menu"
import TestPagination from "./pages/pagination"
import TestPopover from "./pages/popover"
import TestProgress from "./pages/progress"
import TestRadioGroup from "./pages/radio-group"
import TestResizable from "./pages/resizable"
import TestScrollArea from "./pages/scroll-area"
import TestSelect from "./pages/select"
import TestSeparator from "./pages/separator"
import TestSheet from "./pages/sheet"
import TestSidebar from "./pages/sidebar"
import TestSimpleTooltip from "./pages/simple-tooltip"
import TestSkeleton from "./pages/skeleton"
import TestSlider from "./pages/slider"
import TestSonner from "./pages/sonner"
import TestSwitch from "./pages/switch"
import TestTable from "./pages/table"
import TestTabs from "./pages/tabs"
import TestTextarea from "./pages/textarea"
import TestToggle from "./pages/toggle"
import TestToggleGroup from "./pages/toggle-group"
import TestTooltip from "./pages/tooltip"
import TestUseColorScheme from "./pages/use-color-scheme"

export interface TestPageMeta {
  /** URL segment under /test (and the page file name). */
  slug: string
  /** Display name — the component (or component family) the page demos. */
  title: string
  /** Optional one-liner shown in the index grid and the page header. */
  description?: string
  /** The demo component (default export of pages/<slug>.tsx). */
  Component: ComponentType
}

/**
 * One entry per component exported by @bluevoid/ui — the 46-file shadcn base
 * set (its `pagination` module IS the TODO-named custom mantine-backed
 * control, `use-color-scheme` is the scheme hook) plus the customs the TODO
 * names (ColorPicker family, MultiSelect, DisplayCell, DisplayCellExpanding,
 * SimpleTooltip). The ColorPicker's parts (ColorArea, ColorSwatches,
 * HueSlider, AlphaSlider, useColor) share the `color-picker` page — they are
 * one module and InputColor composes them; useColor is demoed inside that
 * page rather than as a page of its own.
 */
export const testPages: TestPageMeta[] = [
  { slug: "accordion", title: "Accordion", Component: TestAccordion },
  { slug: "alert", title: "Alert", Component: TestAlert },
  {
    slug: "alert-dialog",
    title: "AlertDialog",
    Component: TestAlertDialog,
  },
  { slug: "aspect-ratio", title: "AspectRatio", Component: TestAspectRatio },
  { slug: "avatar", title: "Avatar", Component: TestAvatar },
  { slug: "badge", title: "Badge", Component: TestBadge },
  { slug: "breadcrumb", title: "Breadcrumb", Component: TestBreadcrumb },
  { slug: "button", title: "Button", Component: TestButton },
  { slug: "calendar", title: "Calendar", Component: TestCalendar },
  { slug: "card", title: "Card", Component: TestCard },
  { slug: "carousel", title: "Carousel", Component: TestCarousel },
  { slug: "checkbox", title: "Checkbox", Component: TestCheckbox },
  { slug: "collapsible", title: "Collapsible", Component: TestCollapsible },
  {
    slug: "color-picker",
    title: "ColorPicker",
    description:
      "InputColor and its parts (ColorArea, ColorSwatches, HueSlider, AlphaSlider, useColor). The page wraps the demos in TranslationsProvider — the component reads t.color_palette; nesting is harmless under the app's root provider.",
    Component: TestColorPicker,
  },
  { slug: "command", title: "Command", Component: TestCommand },
  { slug: "context-menu", title: "ContextMenu", Component: TestContextMenu },
  { slug: "dialog", title: "Dialog", Component: TestDialog },
  { slug: "display-cell", title: "DisplayCell", Component: TestDisplayCell },
  {
    slug: "display-cell-expanding",
    title: "DisplayCellExpanding",
    Component: TestDisplayCellExpanding,
  },
  { slug: "drawer", title: "Drawer", Component: TestDrawer },
  {
    slug: "dropdown-menu",
    title: "DropdownMenu",
    Component: TestDropdownMenu,
  },
  { slug: "form", title: "Form", Component: TestForm },
  { slug: "hover-card", title: "HoverCard", Component: TestHoverCard },
  { slug: "input", title: "Input", Component: TestInput },
  { slug: "input-otp", title: "InputOTP", Component: TestInputOtp },
  { slug: "label", title: "Label", Component: TestLabel },
  { slug: "menubar", title: "Menubar", Component: TestMenubar },
  {
    slug: "multi-select",
    title: "MultiSelect",
    description:
      "Self-contained port of the legacy FancyMultiSelect example — the FRAMEWORKS options are hardcoded in the component.",
    Component: TestMultiSelect,
  },
  {
    slug: "navigation-menu",
    title: "NavigationMenu",
    Component: TestNavigationMenu,
  },
  {
    slug: "pagination",
    title: "Pagination",
    description:
      "The TODO-named custom control: mantine usePagination-backed, with its compound parts and usePaginationState hook.",
    Component: TestPagination,
  },
  { slug: "popover", title: "Popover", Component: TestPopover },
  { slug: "progress", title: "Progress", Component: TestProgress },
  { slug: "radio-group", title: "RadioGroup", Component: TestRadioGroup },
  { slug: "resizable", title: "Resizable", Component: TestResizable },
  { slug: "scroll-area", title: "ScrollArea", Component: TestScrollArea },
  { slug: "select", title: "Select", Component: TestSelect },
  { slug: "separator", title: "Separator", Component: TestSeparator },
  { slug: "sheet", title: "Sheet", Component: TestSheet },
  {
    slug: "sidebar",
    title: "Sidebar",
    description:
      "Desktop (md+) layout demo; below the breakpoint the sidebar becomes a Sheet.",
    Component: TestSidebar,
  },
  {
    slug: "simple-tooltip",
    title: "SimpleTooltip",
    description:
      "Legacy CSS-tooltip port — needs the .tooltip rules from @bluevoid/ui/theme.css, which the harness loads.",
    Component: TestSimpleTooltip,
  },
  { slug: "skeleton", title: "Skeleton", Component: TestSkeleton },
  { slug: "slider", title: "Slider", Component: TestSlider },
  {
    slug: "sonner",
    title: "Sonner",
    description: "Toaster from the package; toasts fire from the buttons below.",
    Component: TestSonner,
  },
  { slug: "switch", title: "Switch", Component: TestSwitch },
  { slug: "table", title: "Table", Component: TestTable },
  { slug: "tabs", title: "Tabs", Component: TestTabs },
  { slug: "textarea", title: "Textarea", Component: TestTextarea },
  { slug: "toggle", title: "Toggle", Component: TestToggle },
  {
    slug: "toggle-group",
    title: "ToggleGroup",
    Component: TestToggleGroup,
  },
  { slug: "tooltip", title: "Tooltip", Component: TestTooltip },
  {
    slug: "use-color-scheme",
    title: "useColorScheme",
    description:
      "Hook demo — writes data-color-scheme on <html> + localStorage; the theme.css variants react to the attribute.",
    Component: TestUseColorScheme,
  },
]

export function getTestPage(slug: string): TestPageMeta | undefined {
  return testPages.find((page) => page.slug === slug)
}