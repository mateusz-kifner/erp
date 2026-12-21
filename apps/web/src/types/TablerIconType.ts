import type { IconProps } from "@tabler/icons-react"
import type { ForwardRefExoticComponent, RefAttributes } from "react"

// The component type @tabler/icons-react 3.x icons actually are. The legacy
// definition used `RefAttributes<Icon>`, but in 3.x `Icon` is not an SVG
// element type, so every icon assignment errored; this is the concrete type
// the package exports (and what every `icon: IconX` entry in navigationData
// and the page metadata arrays carries).
//
// `export type { ... as default }` instead of `export default` because
// verbatimModuleSyntax forbids a value-position default export of a type.
type TablerIconType = ForwardRefExoticComponent<
  IconProps & RefAttributes<SVGSVGElement>
>

export type { TablerIconType as default }
