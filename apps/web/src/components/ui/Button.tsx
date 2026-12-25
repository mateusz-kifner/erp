import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/utils/cn"
import { forwardRef, type ReactNode } from "react"

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-nowrap ring-offset-background transition-colors focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "text-destructive-foreground bg-destructive hover:bg-destructive/90",
        outline:
          "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        xs: "h-6 px-2",
        sm: "h-9 rounded-md px-3",
        default: "h-10 px-4 py-2",
        lg: "h-11 rounded-md px-8 text-lg",
        xl: "h-14 rounded-md px-10 text-xl",
        icon: "h-10 w-10",
        // 6.5 B1 (additive — upstream vega dimensions, Tailwind 4 size-*):
        // registry components compose against these (AttachmentAction
        // defaults to icon-xs). Existing sizes are untouched — the test
        // pins buttonVariants for them.
        "icon-xs": "size-6",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  leftSection?: ReactNode
  rightSection?: ReactNode
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>((props, ref) => {
  const {
    className,
    variant,
    size,
    asChild = false,
    leftSection,
    rightSection,
    children,
    ...moreProps
  } = props
  const classes = cn(buttonVariants({ variant, size, className }))
  // 6.5 C1 (the S15 residual, fix sketch in step6-email-s15-report.md §5):
  // the section guards below are a BUTTON-PATH-ONLY feature. Under
  // `asChild`, Radix's Slot clones a single child element — the guards'
  // `false` placeholders break that contract (React.Children.only throws,
  // crashing the page via the error boundary; verified pre-fix by
  // Button.test.tsx). So the asChild path passes `children` straight to
  // Slot (the sections are ignored there — documented in the test).
  if (asChild) {
    return (
      <Slot className={classes} ref={ref} {...moreProps}>
        {children}
      </Slot>
    )
  }
  return (
    <button className={classes} ref={ref} {...moreProps}>
      {!!leftSection && leftSection}
      {children}
      {!!rightSection && rightSection}
    </button>
  )
})
Button.displayName = "Button"

export { buttonVariants, Button as default }
