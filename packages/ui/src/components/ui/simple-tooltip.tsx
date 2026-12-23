import type { ReactNode } from "react"

// Class contract (fixed in the step-3 verification pass): every fragment is
// a standalone, space-separated token — `tooltip` + caller classes on the
// wrapper; `tooltip-text` + the `tooltip-text-{position}-{align}` positioning
// rule + the Tailwind `delay-*` transition-delay (on the bubble, where the
// theme.css transition lives) + caller classes on the bubble. The verbatim
// legacy port glued all of these together (e.g.
// `dark:text-stone-200top-center`), so no theme.css rule ever matched and the
// bubble stayed permanently visible; the glue is gone.
export interface SimpleTooltipProps {
  tooltip: ReactNode
  className?: string
  classNameTooltip?: string
  delay?:
    | "delay-0"
    | "delay-75"
    | "delay-100"
    | "delay-150"
    | "delay-200"
    | "delay-300"
    | "delay-500"
    | "delay-700"
    | "delay-1000"
    | "delay-1500"
    | "delay-2000"
    | "delay-2500"
    | "delay-3000"
  children?: ReactNode
  position?: "top" | "left" | "bottom" | "right"
  align?: "start" | "center" | "end"
  disabled?: boolean
}

function SimpleTooltip(props: SimpleTooltipProps) {
  const {
    children,
    tooltip,
    className,
    classNameTooltip,
    delay = "delay-1500",
    position = "top",
    align = "center",
    disabled = false,
  } = props

  if (disabled) return children

  return (
    <div className={`tooltip ${className ?? ""}`}>
      {children}
      <div
        className={`tooltip-text tooltip-text-${position}-${align} ${delay} bg-stone-300 text-base font-normal text-stone-800 normal-case after:border-transparent after:border-t-stone-200 dark:bg-stone-800 dark:after:border-t-stone-800 dark:text-stone-200 ${classNameTooltip ?? ""}`}
      >
        {tooltip}
      </div>
    </div>
  )
}

export default SimpleTooltip
