// Ported 1:1 from the legacy app
// (src/components/editable/EditableJSON.tsx) — stage F (settings group):
// the editable/shadcn test pages render it.
import type EditableInput from "@/types/EditableInput"
import { useEditableContext } from "./Editable"

interface EditableJSONProps extends EditableInput<string> {}

const EditableJSON = (props: EditableJSONProps) => {
  const { value } = useEditableContext(props)
  return (
    <div className="flex-grow">
      <code
        style={{
          overflow: "hidden",
          maxWidth: "100%",
          padding: "0",
          boxSizing: "border-box",
          whiteSpace: "pre",
        }}
      >
        {JSON.stringify(value, null, 2)}
      </code>
    </div>
  )
}

export default EditableJSON
