// Ported 1:1 from the legacy app
// (src/components/editable/EditableObject.tsx). The EXPENSE page's
// "Paragon" array uses it (one editable object per array element); the
// stage-A component library did not need it yet. The legacy file carried
// an unused `useId()` and an unused destructured `className` — dropped
// (the new app's lint rejects unused locals).
import { type ReactNode } from "react"
import Editable, { useEditableContextWithoutOverride } from "./Editable"
import { Label } from "../ui/Label"

interface EditableObjectProps {
  children: ReactNode
  data?: Record<string | number, any>
  onSubmit?: (key: string | number, value: any) => void
  keyName?: string | number
  className?: string
  label?: string
}

function EditableObject(props: EditableObjectProps) {
  const { children, keyName, label } = props
  if (keyName === undefined) throw new Error("keyName not defined")
  const context = useEditableContextWithoutOverride()
  const data = props?.data?.[keyName] ?? context.data?.[keyName] ?? {}
  const superOnSubmit = props.onSubmit ?? context.onSubmit
  const onSubmit = (key: string | number, value: any) => {
    if (typeof key === "number")
      throw new Error("EditableObject received number key")
    const newData = { ...data }
    newData[key] = value
    superOnSubmit?.(keyName, newData)
    console.log("ObjSET: ", key, value)
  }

  return (
    <>
      <Label label={label} />
      <Editable onSubmit={onSubmit} data={data}>
        {children}
      </Editable>
    </>
  )
}

export default EditableObject
