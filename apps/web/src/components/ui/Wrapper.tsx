// Ported 1:1 from the legacy app (src/components/ui/Wrapper.tsx).
// Needed by the TASK page's TaskView (the stage-A component library did
// not use it yet); placement: components/ui, like the legacy app.
import { type ReactElement, type ReactNode, cloneElement } from "react"

interface WrapperProps {
  children: ReactElement
  wrapperClassName?: string
  wrapperLeftSection?: ReactNode
  wrapperRightSection?: ReactNode

  [key: string]: any
}

function Wrapper(props: WrapperProps) {
  const {
    children,
    wrapperClassName,
    wrapperLeftSection,
    wrapperRightSection,
    ...innerProps
  } = props

  return (
    <div className={wrapperClassName}>
      {!!wrapperLeftSection && wrapperLeftSection}
      {cloneElement(children, innerProps)}
      {!!wrapperRightSection && wrapperRightSection}
    </div>
  )
}

export default Wrapper
