// Ported from the legacy `src/pages/erp/settings/tests.tsx` (Next.js
// page) — the EditableArray edge-case sheet. Route-level extraction.
//
// Port decisions (recorded):
//
// - The legacy `getStaticProps` notFound-in-production guard is not
//   carried (no static-export lifecycle in TanStack Start).
// - GATING: legacy had none — faithful.
import { useId, useState } from "react"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/Card"
import Editable, { type Key } from "@/components/editable/Editable"
import EditableArray from "@/components/editable/EditableArray"
import EditableColor from "@/components/editable/EditableColor"
import EditableShortText from "@/components/editable/EditableShortText"

function TestsPage() {
  const uuid = useId()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- legacy
  // `Record<Key, any>` kept verbatim.
  const [data, setData] = useState<Record<Key, any>>({
    EditableArrayUndef: undefined,
    EditableArrayColor: [],
    EditableArrayTest: [],
  })
  return (
    <div className="mx-auto flex max-w-screen-xl flex-col gap-4 p-2 pb-96">
      <Card key={`${uuid}`}>
        <CardHeader>
          <CardTitle>Arrays</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="min-h-28 whitespace-pre-wrap font-mono">
            {JSON.stringify(data, null, 2)}
          </div>
          <Editable
            data={data}
            onSubmit={(key, val) =>
              setData((prev) => ({ ...prev, [key]: val }))
            }
          >
            <EditableArray
              keyName="EditableArrayUndef"
              label="EditableArrayUndef"
            >
              <EditableShortText />
            </EditableArray>
            <EditableArray
              keyName="EditableArrayTest"
              label="EditableArrayTest"
            >
              <EditableShortText />
            </EditableArray>
            <EditableArray
              keyName="EditableArrayColor"
              label="EditableArrayColor"
            >
              <EditableColor />
            </EditableArray>
          </Editable>
        </CardContent>
      </Card>
    </div>
  )
}

export default TestsPage
